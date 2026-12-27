// preview pictures only: the check browser has no WebGL, so OpenLayers draws the same style and tiles on a 2D canvas
const { Map: OL, View, Overlay, proj: { fromLonLat } } = window.ol, { apply } = window.olms;
export class Map {
  constructor(o) {
    this.el = document.getElementById(o.container); this.h = {}; this.el.dir = "ltr";
    this.m = new OL({ target: this.el, controls: [], view: new View({ center: fromLonLat(o.center), zoom: o.zoom + 1 }) });
    this.m.getView().on("change:resolution", () => this.fire("zoom"));
    this.touchZoomRotate = { disableRotation() {} };
  }
  fire(n, ...a) { (this.h[n] ?? []).forEach((f) => f(...a)); }
  on(n, f, g) { (this.h[n] ??= []).push(g ?? f); return this; }
  async setStyle(url, { transformStyle }) {
    const s = transformStyle(null, await (await fetch(url)).json());
    this.m.getLayers().clear();
    await apply(this.m, s).catch((e) => console.error("style", e));
    this.fire("style.load");
  }
  getContainer() { return this.el; } getZoom() { return this.m.getView().getZoom() - 1; } getCanvas() { return this.el; }
  addControl() {} getLayer() {} addSource() {} addLayer() {} setLayoutProperty() {}
  easeTo({ center, zoom, padding: p = {} }) {
    const v = this.m.getView(), r = v.getResolutionForZoom(zoom + 1), c = fromLonLat(center);
    v.setZoom(zoom + 1);
    v.setCenter([c[0] + (((p.right ?? 0) - (p.left ?? 0)) / 2) * r, c[1] - (((p.bottom ?? 0) - (p.top ?? 0)) / 2) * r]);
  }
  flyTo(o) { this.easeTo(o); }
}
export class Marker {
  constructor({ element }) { this.o = new Overlay({ element, positioning: "bottom-center", stopEvent: true }); }
  setLngLat(c) { this.o.setPosition(fromLonLat(c)); return this; }
  addTo(m) { this.m = m.m; m.m.addOverlay(this.o); return this; }
  remove() { this.m?.removeOverlay(this.o); }
}
export class Popup { setLngLat() { return this; } setHTML() { return this; } addTo() { return this; } }
export class NavigationControl {} export class GeolocateControl { on() {} trigger() {} }
