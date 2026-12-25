# Live Telemetry, Flow Animation & Diff

Combines 2Hz zero-history telemetry streaming (`engine.liveMetrics.patch`), hop-by-hop link flow animation (`flowAnimation`), and structural topology diffing (`diffDocuments`).

<demo
  vue="MonitoringFlowDemo.vue"
  title="2Hz Live Telemetry, Hop Flow Animation and Structural Diff"
  description="Stream live CPU/alarm metrics without polluting undo history, play hop-by-hop flows, and compare topology versions."
/>
