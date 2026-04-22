import { IInputs, IOutputs } from "./generated/ManifestTypes";

type Mode = "select" | "wire";
type TemplateType = "Busbar" | "RMU" | "CapacitorBank" | "Transformer";

interface Point {
  x: number;
  y: number;
}

interface Connector {
  id: string;
  x: number;
  y: number;
}

interface NodeItem extends Point {
  id: string;
  type: TemplateType;
  label: string;
}

type WireEndpoint =
  | { kind: "point"; x: number; y: number }
  | { kind: "connector"; nodeId: string; connectorId: string };

interface WireItem {
  id: string;
  from: WireEndpoint;
  to: WireEndpoint;
}

interface DiagramState {
  version: 1;
  nodes: NodeItem[];
  wires: WireItem[];
}

interface PendingWire {
  start: WireEndpoint;
  preview: Point;
}

export class CircuitDiagramBuilder implements ComponentFramework.StandardControl<IInputs, IOutputs> {
  private context!: ComponentFramework.Context<IInputs>;
  private notifyOutputChanged!: () => void;
  private container!: HTMLDivElement;
  private root!: HTMLDivElement;
  private stage!: SVGSVGElement;
  private toolbar!: HTMLDivElement;
  private toolbox!: HTMLDivElement;
  private statusBar!: HTMLDivElement;
  private mode: Mode = "select";
  private selectedTemplate: TemplateType | null = null;
  private state: DiagramState = { version: 1, nodes: [], wires: [] };
  private outputJson = "";
  private lastExternalJson = "";
  private readOnly = false;
  private canvasWidth = 1400;
  private canvasHeight = 900;
  private selectedNodeId: string | null = null;
  private pendingWire: PendingWire | null = null;
  private draggingNodeId: string | null = null;
  private dragOffset: Point = { x: 0, y: 0 };
  private boundMouseMove!: EventListener;
  private boundMouseUp!: EventListener;
  private boundStageClick!: EventListener;
  private boundStageMouseDown!: EventListener;
  private boundKeyDown!: EventListener;

  constructor() {}

  public init(
    context: ComponentFramework.Context<IInputs>,
    notifyOutputChanged: () => void,
    _state: ComponentFramework.Dictionary,
    container: HTMLDivElement
  ): void {
    this.context = context;
    this.notifyOutputChanged = notifyOutputChanged;
    this.container = container;

    this.readContext(context);

    this.root = document.createElement("div");
    this.root.className = "cdb-root";

    this.toolbar = document.createElement("div");
    this.toolbar.className = "cdb-toolbar";
    this.root.appendChild(this.toolbar);

    const body = document.createElement("div");
    body.className = "cdb-body";
    this.root.appendChild(body);

    this.toolbox = document.createElement("div");
    this.toolbox.className = "cdb-toolbox";
    body.appendChild(this.toolbox);

    const stageHost = document.createElement("div");
    stageHost.className = "cdb-stage-host";
    body.appendChild(stageHost);

    this.stage = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.stage.setAttribute("class", "cdb-stage");
    this.stage.setAttribute("viewBox", `0 0 ${this.canvasWidth} ${this.canvasHeight}`);
    this.stage.setAttribute("role", "img");
    this.stage.setAttribute("aria-label", "Circuit diagram builder canvas");
    stageHost.appendChild(this.stage);

    this.statusBar = document.createElement("div");
    this.statusBar.className = "cdb-status";
    this.root.appendChild(this.statusBar);

    this.container.appendChild(this.root);

    this.boundStageClick = this.handleStageClick.bind(this);
    this.boundStageMouseDown = this.handleStageMouseDown.bind(this);
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundMouseUp = this.handleMouseUp.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);

    this.stage.addEventListener("click", this.boundStageClick);
    this.stage.addEventListener("mousedown", this.boundStageMouseDown);
    document.addEventListener("mousemove", this.boundMouseMove);
    document.addEventListener("mouseup", this.boundMouseUp);
    window.addEventListener("keydown", this.boundKeyDown);

    this.renderToolbar();
    this.renderToolbox();
    this.render();
  }

  public updateView(context: ComponentFramework.Context<IInputs>): void {
    this.context = context;
    this.readContext(context);

    const externalJson = context.parameters.DiagramJson.raw || "";
    if (externalJson !== this.lastExternalJson && externalJson !== this.outputJson) {
      this.tryLoadDiagram(externalJson);
    }

    this.stage.setAttribute("viewBox", `0 0 ${this.canvasWidth} ${this.canvasHeight}`);
    this.renderToolbar();
    this.renderToolbox();
    this.render();
  }

  public getOutputs(): IOutputs {
    return {
      DiagramJson: this.outputJson,
    };
  }

  public destroy(): void {
    this.stage.removeEventListener("click", this.boundStageClick);
    this.stage.removeEventListener("mousedown", this.boundStageMouseDown);
    document.removeEventListener("mousemove", this.boundMouseMove);
    document.removeEventListener("mouseup", this.boundMouseUp);
    window.removeEventListener("keydown", this.boundKeyDown);
  }

  private readContext(context: ComponentFramework.Context<IInputs>): void {
    this.readOnly = Boolean(context.parameters.ReadOnly.raw);
    this.canvasWidth = Math.max(800, context.parameters.CanvasWidth.raw ?? 1400);
    this.canvasHeight = Math.max(500, context.parameters.CanvasHeight.raw ?? 900);
    this.lastExternalJson = context.parameters.DiagramJson.raw || "";

    if (!this.outputJson && this.lastExternalJson) {
      this.tryLoadDiagram(this.lastExternalJson);
    }
  }

  private tryLoadDiagram(value: string): void {
    if (!value) {
      this.state = { version: 1, nodes: [], wires: [] };
      this.outputJson = "";
      this.selectedNodeId = null;
      this.pendingWire = null;
      return;
    }

    try {
      const parsed = JSON.parse(value) as DiagramState;
      if (parsed && Array.isArray(parsed.nodes) && Array.isArray(parsed.wires)) {
        this.state = {
          version: 1,
          nodes: parsed.nodes,
          wires: parsed.wires,
        };
        this.outputJson = JSON.stringify(this.state, null, 2);
      }
    } catch {
      // Ignore invalid JSON and keep current state.
    }
  }

  private renderToolbar(): void {
    this.toolbar.innerHTML = "";

    const title = document.createElement("div");
    title.className = "cdb-title";
    title.textContent = "Circuit Diagram Builder";
    this.toolbar.appendChild(title);

    const leftGroup = document.createElement("div");
    leftGroup.className = "cdb-toolbar-group";
    this.toolbar.appendChild(leftGroup);

    leftGroup.appendChild(this.createToolbarButton("Select", this.mode === "select", () => {
      this.mode = "select";
      this.selectedTemplate = null;
      this.pendingWire = null;
      this.render();
    }));

    leftGroup.appendChild(this.createToolbarButton("Wire", this.mode === "wire", () => {
      this.mode = "wire";
      this.selectedTemplate = null;
      this.pendingWire = null;
      this.render();
    }));

    const rightGroup = document.createElement("div");
    rightGroup.className = "cdb-toolbar-group";
    this.toolbar.appendChild(rightGroup);

    rightGroup.appendChild(this.createToolbarButton("Delete", false, () => {
      this.deleteSelectedNode();
    }, !this.selectedNodeId || this.readOnly));

    rightGroup.appendChild(this.createToolbarButton("Export JSON", false, () => {
      this.copyJsonToClipboard();
    }, false));

    rightGroup.appendChild(this.createToolbarButton("Clear", false, () => {
      if (this.readOnly) return;
      this.state = { version: 1, nodes: [], wires: [] };
      this.selectedNodeId = null;
      this.pendingWire = null;
      this.persist();
      this.render();
    }, this.readOnly));
  }

  private renderToolbox(): void {
    this.toolbox.innerHTML = "";

    const heading = document.createElement("div");
    heading.className = "cdb-toolbox-heading";
    heading.textContent = "Templates";
    this.toolbox.appendChild(heading);

    const description = document.createElement("div");
    description.className = "cdb-toolbox-text";
    description.textContent = this.readOnly
      ? "Read-only mode"
      : "Click a template, then click the canvas to place it.";
    this.toolbox.appendChild(description);

    (["Busbar", "RMU", "CapacitorBank", "Transformer"] as TemplateType[]).forEach((template) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cdb-template ${this.selectedTemplate === template ? "active" : ""}`;
      btn.disabled = this.readOnly;
      btn.innerHTML = `<span class="cdb-template-name">${template}</span><span class="cdb-template-caption">${this.getTemplateCaption(template)}</span>`;
      btn.addEventListener("click", () => {
        this.selectedTemplate = this.selectedTemplate === template ? null : template;
        this.mode = "select";
        this.pendingWire = null;
        this.renderToolbox();
        this.render();
      });
      this.toolbox.appendChild(btn);
    });

    const legend = document.createElement("div");
    legend.className = "cdb-toolbox-text cdb-legend";
    legend.innerHTML = [
      "• Drag symbols to reposition",
      "• Use Wire mode and click connector dots to connect assets",
      "• Export JSON for saving back to Dataverse or a table",
    ].join("<br />");
    this.toolbox.appendChild(legend);
  }

  private createToolbarButton(label: string, active: boolean, onClick: () => void, disabled = false): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cdb-btn ${active ? "active" : ""}`;
    btn.disabled = disabled;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  private handleStageClick(event: Event): void {
    const mouse = event as MouseEvent;
    const target = mouse.target as HTMLElement;
    const point = this.toStagePoint(mouse);
    const connectorInfo = this.readConnectorFromTarget(target);

    if (this.readOnly) {
      if (!connectorInfo) {
        this.selectedNodeId = this.readNodeIdFromTarget(target);
        this.render();
      }
      return;
    }

    if (this.selectedTemplate) {
      this.addNode(this.selectedTemplate, point);
      this.selectedTemplate = null;
      this.renderToolbox();
      this.render();
      return;
    }

    if (this.mode === "wire") {
      this.handleWirePlacement(point, connectorInfo);
      return;
    }

    const nodeId = this.readNodeIdFromTarget(target);
    this.selectedNodeId = nodeId;
    this.render();
  }

  private handleStageMouseDown(event: Event): void {
    const mouse = event as MouseEvent;
    if (this.readOnly || this.mode !== "select" || this.selectedTemplate) {
      return;
    }

    const target = mouse.target as HTMLElement;
    const nodeId = this.readNodeIdFromTarget(target);
    if (!nodeId) {
      return;
    }

    const node = this.state.nodes.find((item) => item.id === nodeId);
    if (!node) {
      return;
    }

    const point = this.toStagePoint(mouse);
    this.draggingNodeId = nodeId;
    this.selectedNodeId = nodeId;
    this.dragOffset = { x: point.x - node.x, y: point.y - node.y };
    this.render();
  }

  private handleMouseMove(event: Event): void {
    const mouse = event as MouseEvent;
    const point = this.toStagePoint(mouse);

    if (this.pendingWire) {
      this.pendingWire.preview = point;
      this.render();
    }

    if (!this.draggingNodeId) {
      return;
    }

    const node = this.state.nodes.find((item) => item.id === this.draggingNodeId);
    if (!node) {
      return;
    }

    node.x = this.clamp(point.x - this.dragOffset.x, 70, this.canvasWidth - 70);
    node.y = this.clamp(point.y - this.dragOffset.y, 50, this.canvasHeight - 50);
    this.persist(false);
    this.render();
  }

  private handleMouseUp(): void {
    if (this.draggingNodeId) {
      this.draggingNodeId = null;
      this.persist();
      this.render();
    }
  }

  private handleKeyDown(event: Event): void {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === "Escape") {
      this.pendingWire = null;
      this.selectedTemplate = null;
      this.renderToolbox();
      this.render();
      return;
    }

    if ((keyEvent.key === "Delete" || keyEvent.key === "Backspace") && this.selectedNodeId) {
      this.deleteSelectedNode();
    }
  }

  private handleWirePlacement(point: Point, connectorInfo: { nodeId: string; connectorId: string } | null): void {
    if (!this.pendingWire) {
      this.pendingWire = {
        start: connectorInfo
          ? { kind: "connector", nodeId: connectorInfo.nodeId, connectorId: connectorInfo.connectorId }
          : { kind: "point", x: point.x, y: point.y },
        preview: point,
      };
      this.selectedNodeId = connectorInfo?.nodeId ?? null;
      this.render();
      return;
    }

    const end: WireEndpoint = connectorInfo
      ? { kind: "connector", nodeId: connectorInfo.nodeId, connectorId: connectorInfo.connectorId }
      : { kind: "point", x: point.x, y: point.y };

    this.state.wires.push({
      id: this.newId("wire"),
      from: this.pendingWire.start,
      to: end,
    });

    this.pendingWire = null;
    this.persist();
    this.render();
  }

  private addNode(type: TemplateType, point: Point): void {
    const node: NodeItem = {
      id: this.newId("node"),
      type,
      label: type,
      x: this.clamp(point.x, 80, this.canvasWidth - 80),
      y: this.clamp(point.y, 60, this.canvasHeight - 60),
    };

    this.state.nodes.push(node);
    this.selectedNodeId = node.id;
    this.persist();
  }

  private deleteSelectedNode(): void {
    if (!this.selectedNodeId || this.readOnly) {
      return;
    }

    const selected = this.selectedNodeId;
    this.state.nodes = this.state.nodes.filter((item) => item.id !== selected);
    this.state.wires = this.state.wires.filter((wire) => {
      const fromNode = wire.from.kind === "connector" ? wire.from.nodeId : null;
      const toNode = wire.to.kind === "connector" ? wire.to.nodeId : null;
      return fromNode !== selected && toNode !== selected;
    });
    this.selectedNodeId = null;
    this.persist();
    this.render();
  }

  private copyJsonToClipboard(): void {
    const payload = this.outputJson || JSON.stringify(this.state, null, 2);
    const nav = window.navigator as Navigator & {
      clipboard?: { writeText: (value: string) => Promise<void> };
    };

    if (nav.clipboard && typeof nav.clipboard.writeText === "function") {
      nav.clipboard.writeText(payload).catch(() => {
        this.statusBar.textContent = "Unable to access clipboard in this host.";
      });
      this.statusBar.textContent = "Diagram JSON copied to clipboard.";
      return;
    }

    this.statusBar.textContent = "Clipboard API is not available in this host.";
  }

  private render(): void {
    const selectedTemplateText = this.selectedTemplate ? `Insert ${this.selectedTemplate}: click canvas to place.` : "";
    const pendingWireText = this.pendingWire ? "Wire mode: click end point or connector." : "";
    this.statusBar.textContent = this.readOnly
      ? "Read-only mode"
      : selectedTemplateText || pendingWireText || `Mode: ${this.mode === "wire" ? "Wire" : "Select"}`;

    const nodesMarkup = this.state.nodes.map((node) => this.renderNode(node)).join("\n");
    const wireMarkup = this.state.wires.map((wire) => this.renderWire(wire)).join("\n");
    const previewMarkup = this.pendingWire ? this.renderPendingWire() : "";

    this.stage.innerHTML = `
      <defs>
        <pattern id="cdb-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e8ecf1" stroke-width="1" />
        </pattern>
        <marker id="cdb-wire-dot" markerWidth="6" markerHeight="6" refX="3" refY="3">
          <circle cx="3" cy="3" r="2.5" fill="#2f6fed" />
        </marker>
      </defs>
      <rect x="0" y="0" width="${this.canvasWidth}" height="${this.canvasHeight}" fill="url(#cdb-grid)" />
      <g class="cdb-wires">${wireMarkup}</g>
      <g class="cdb-preview">${previewMarkup}</g>
      <g class="cdb-nodes">${nodesMarkup}</g>
    `;
  }

  private renderPendingWire(): string {
    if (!this.pendingWire) {
      return "";
    }
    const start = this.resolveEndpoint(this.pendingWire.start);
    const end = this.pendingWire.preview;
    return `<line class="cdb-wire preview" x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" />`;
  }

  private renderWire(wire: WireItem): string {
    const start = this.resolveEndpoint(wire.from);
    const end = this.resolveEndpoint(wire.to);
    return `<line class="cdb-wire" x1="${start.x}" y1="${start.y}" x2="${end.x}" y2="${end.y}" />`;
  }

  private renderNode(node: NodeItem): string {
    const selected = this.selectedNodeId === node.id ? "selected" : "";
    const connectors = this.getConnectors(node.type)
      .map((connector) => {
        const x = node.x + connector.x;
        const y = node.y + connector.y;
        return `<circle class="cdb-connector" data-role="connector" data-node-id="${node.id}" data-connector-id="${connector.id}" cx="${x}" cy="${y}" r="6" />`;
      })
      .join("");

    return `
      <g class="cdb-node ${selected}" data-role="node" data-node-id="${node.id}" transform="translate(${node.x},${node.y})">
        ${this.symbolMarkup(node)}
        <text class="cdb-label" x="0" y="52" text-anchor="middle">${this.escapeText(node.label)}</text>
      </g>
      ${connectors}
    `;
  }

  private symbolMarkup(node: NodeItem): string {
    switch (node.type) {
      case "Busbar":
        return `
          <rect x="-75" y="-8" width="150" height="16" rx="8" class="cdb-symbol-fill" />
          <line x1="-75" y1="0" x2="75" y2="0" class="cdb-symbol-line heavy" />
        `;
      case "RMU":
        return `
          <rect x="-55" y="-35" width="110" height="70" rx="10" class="cdb-symbol-fill" />
          <line x1="-40" y1="-15" x2="0" y2="-15" class="cdb-symbol-line" />
          <line x1="0" y1="-15" x2="20" y2="5" class="cdb-symbol-line" />
          <line x1="-40" y1="15" x2="20" y2="15" class="cdb-symbol-line" />
          <circle cx="28" cy="15" r="7" class="cdb-symbol-line nofill" />
        `;
      case "CapacitorBank":
        return `
          <line x1="0" y1="-35" x2="0" y2="-14" class="cdb-symbol-line" />
          <line x1="-28" y1="-14" x2="-28" y2="20" class="cdb-symbol-line" />
          <line x1="-16" y1="-14" x2="-16" y2="20" class="cdb-symbol-line" />
          <line x1="-6" y1="-14" x2="-6" y2="20" class="cdb-symbol-line" />
          <line x1="6" y1="-14" x2="6" y2="20" class="cdb-symbol-line" />
          <line x1="16" y1="-14" x2="16" y2="20" class="cdb-symbol-line" />
          <line x1="28" y1="-14" x2="28" y2="20" class="cdb-symbol-line" />
          <line x1="-40" y1="20" x2="40" y2="20" class="cdb-symbol-line" />
        `;
      case "Transformer":
      default:
        return `
          <circle cx="-18" cy="0" r="19" class="cdb-symbol-line nofill" />
          <circle cx="18" cy="0" r="19" class="cdb-symbol-line nofill" />
          <line x1="-65" y1="0" x2="-37" y2="0" class="cdb-symbol-line" />
          <line x1="37" y1="0" x2="65" y2="0" class="cdb-symbol-line" />
        `;
    }
  }

  private getConnectors(type: TemplateType): Connector[] {
    switch (type) {
      case "Busbar":
        return [
          { id: "left", x: -75, y: 0 },
          { id: "mid", x: 0, y: 0 },
          { id: "right", x: 75, y: 0 },
        ];
      case "RMU":
        return [
          { id: "top", x: 0, y: -35 },
          { id: "left", x: -55, y: 0 },
          { id: "right", x: 55, y: 0 },
          { id: "bottom", x: 0, y: 35 },
        ];
      case "CapacitorBank":
        return [
          { id: "top", x: 0, y: -35 },
          { id: "bottom", x: 0, y: 20 },
        ];
      case "Transformer":
      default:
        return [
          { id: "left", x: -65, y: 0 },
          { id: "right", x: 65, y: 0 },
        ];
    }
  }

  private resolveEndpoint(endpoint: WireEndpoint): Point {
    if (endpoint.kind === "point") {
      return { x: endpoint.x, y: endpoint.y };
    }

    const node = this.state.nodes.find((item) => item.id === endpoint.nodeId);
    if (!node) {
      return { x: 0, y: 0 };
    }

    const connector = this.getConnectors(node.type).find((item) => item.id === endpoint.connectorId);
    if (!connector) {
      return { x: node.x, y: node.y };
    }

    return {
      x: node.x + connector.x,
      y: node.y + connector.y,
    };
  }

  private readNodeIdFromTarget(target: HTMLElement): string | null {
    const source = target.closest("[data-role='node']") as HTMLElement | null;
    return source?.dataset.nodeId || null;
  }

  private readConnectorFromTarget(target: HTMLElement): { nodeId: string; connectorId: string } | null {
    const source = target.closest("[data-role='connector']") as HTMLElement | null;
    if (!source?.dataset.nodeId || !source.dataset.connectorId) {
      return null;
    }
    return {
      nodeId: source.dataset.nodeId,
      connectorId: source.dataset.connectorId,
    };
  }

  private toStagePoint(event: MouseEvent): Point {
    const rect = this.stage.getBoundingClientRect();
    const scaleX = this.canvasWidth / Math.max(rect.width, 1);
    const scaleY = this.canvasHeight / Math.max(rect.height, 1);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  private persist(notify = true): void {
    this.outputJson = JSON.stringify(this.state, null, 2);
    if (notify) {
      this.notifyOutputChanged();
    }
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }

  private getTemplateCaption(type: TemplateType): string {
    switch (type) {
      case "Busbar":
        return "Main conductor";
      case "RMU":
        return "Ring main unit";
      case "CapacitorBank":
        return "Reactive power";
      case "Transformer":
      default:
        return "Step-up / step-down";
    }
  }

  private newId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  }

  private escapeText(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
}
