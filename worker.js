// Runs a template build, template previews or Erode all on its own copy of the painter, so the page stays responsive. Stopping = terminate.
// In the download the runtime and the module come with this script (see app.js); online they are separate files.
if (!self.TeaVM) importScripts('painter.wasm-runtime.js');
let ready = TeaVM.wasmGC.load(self.LANDSMITH_WASM ? Uint8Array.from(atob(self.LANDSMITH_WASM), c => c.charCodeAt(0)) : 'painter.wasm');
self.cwpProgress = p => postMessage({ progress: p });
onmessage = async e => {
  const d = e.data;
  try {
    const E = (await ready).exports;
    let out;
    if (d.names !== undefined) E.namesLoad(d.names); // the player's name parts: template villages are named with them
    if (d.op === 'template') out = E.buildTemplate(d.kind, new Int32Array(d.values), d.outside, d.w, d.h, d.bpp, d.minY, d.maxY, d.sea, d.seed);
    else if (d.op === 'tpreview') out = E.templatePreviews(d.kind, new Int32Array(d.values), d.outside, d.w, d.h, d.bpp, d.minY, d.maxY, d.sea, d.seed, d.big, d.mini);
    else if (d.op === 'cpreview') out = E.climateTemplatePreview(d.cfg, d.kind, new Int32Array(d.values), d.outside, d.seed, d.w, d.h, d.bpp, d.minY, d.maxY, d.sea);
    else if (d.op === 'fromBiomes') out = E.fromBiomes(new Int8Array(d.cwpm), d.seed);
    // The 3D preview: sampling workers make a share of the samples each, drawing workers a band of the picture each.
    else if (d.op === 'pvinit') {
      for (const [id, c] of d.blocks) E.addBlock(id, c, id);
      for (const [id, [t, rain]] of d.climate) E.addClimate(id, t, !!rain);
      E.previewInit(new Int8Array(d.cwpm), d.seed, d.dim);
      return postMessage({ id: d.id, result: null });
    }
    else if (d.op === 'pvsamples') out = E.previewSamples(d.cx, d.cz, d.n, d.step, new Int32Array(d.indexes));
    else if (d.op === 'pvstrokes') out = E.previewStrokes(d.text);
    else if (d.op === 'pvsculpts') {
      E.previewSculpts(d.text);
      return postMessage({ id: d.id, result: null });
    }
    else if (d.op === 'pvpainting') {
      for (const [id, c] of d.blocks) E.addBlock(id, c, id);
      E.previewPainting(new Int8Array(d.cwpm), d.dim);
      return postMessage({ id: d.id, result: null });
    }
    else if (d.op === 'pvscene') {
      E.previewScene(new Int32Array(d.planes), d.n, d.step, d.sea, d.minY, 1, d.dim, !!d.roof, d.cx, d.cz);
      return postMessage({ id: d.id, result: null });
    }
    else if (d.op === 'pvrender') {
      if (d.view) E.previewView(...d.view);
      out = d.x0 === undefined ? E.previewRender(d.y0, d.y1, d.pass) : E.previewRenderPart(d.x0, d.x1, d.y0, d.y1, d.pass, d.div || 1);
    }
    else if (d.op === 'image') {
      out = E.imageRun(new Int8Array(d.cwpm), new Int8Array(d.png), d.name, d.biomes, d.low, d.high, d.size, d.grow,
        new Int32Array(d.keys), new Int32Array(d.values), d.ocean, d.riverWidth, d.riverCount);
      const buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
      return postMessage({ result: buf, extra: E.imageStats() }, [buf]);
    }
    else if (d.op === 'check') {
      out = E.imageCheck(new Int8Array(d.cwpm), new Int8Array(d.png), d.name, d.biomes, d.low, d.high, d.size, d.grow,
        new Int32Array(d.wet), d.riverCount, d.riverWidth);
      const buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
      return postMessage({ result: buf, extra: E.checkInfo() }, [buf]);
    }
    else if (d.op === 'smap') { // what 3D sculpting did, for the flat map: this worker's share of it (SculptView)
      out = E.sculptMapMake(new Int8Array(d.cwpm), d.dim, d.unit, d.part, d.parts);
      const buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
      return postMessage({ result: buf, names: E.sculptMapNames(), id: d.id }, [buf]);
    }
    else if (d.op === 'erode') out = E.erode(new Int8Array(d.cwpm), d.sky, d.strength, d.seed);
    const buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    postMessage({ result: buf, tag: d.op, id: d.id }, [buf]);
  } catch (err) {
    postMessage({ error: String(err && err.message || err), id: e.data && e.data.id });
  }
};
