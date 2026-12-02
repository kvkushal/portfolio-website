"use client";

interface TimerExt {
  TIME_ELAPSED_EXT: GLenum;
  GPU_DISJOINT_EXT: GLenum;
}

/**
 * GPU time of a stretch of WebGL work (EXT_disjoint_timer_query_webgl2,
 * exposed by Chrome). Results arrive a few frames later; disjoint results
 * (the GPU was interrupted) are dropped. Without the extension it reports
 * nothing and the pacing governor falls back to tick intervals.
 */
export class GpuTimer {
  private readonly ext: TimerExt | null;
  private active: WebGLQuery | null = null;
  private pending: WebGLQuery[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExt | null;
  }

  get available(): boolean {
    return this.ext !== null;
  }

  begin(): void {
    const { gl, ext } = this;
    // At most a few in flight; and never inside someone else's timer query.
    if (!ext || this.active || this.pending.length > 3 || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return;
    const q = gl.createQuery();
    if (!q) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  end(): void {
    if (!this.ext || !this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }

  /** Hand over every result that has arrived, in ms. */
  poll(take: (ms: number) => void): void {
    const { gl, ext } = this;
    if (!ext) return;
    while (this.pending.length > 0) {
      const q = this.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return;
      this.pending.shift();
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      gl.deleteQuery(q);
      if (!disjoint && ns > 0) take(ns / 1e6);
    }
  }

  dispose(): void {
    if (this.active && this.ext) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    for (const q of [...this.pending, ...(this.active ? [this.active] : [])]) this.gl.deleteQuery(q);
    this.pending = [];
    this.active = null;
  }
}
