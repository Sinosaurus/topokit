# Multi-Edge Parallel Launch & Arrow Reflow

Demonstrates launching multiple edge animations simultaneously with a shared clock phase plus automatic `ping-pong` / `round-trip` arrow reflow:

1. **Single-Step Fan-Out**: Put multiple outgoing edge IDs in `FlowAnimationStep.edgeIds`.
2. **Full Parallel Mode**: Set `mode: 'parallel'` to activate all steps at once.
3. **Selective Multi-Step**: Pass `activeSteps: [0, 2]` to run chosen steps concurrently.
4. **Per-Edge Dictionary**: Use `:edge-animations` for per-edge effects, colors, order badges, and `reflow: true`.

<demo
  vue="AnimationMultiEdgeDemo.vue"
  title="Multi-Edge Parallel Launch and Arrow Reflow"
  description="Switch between 4-way fan-out, full parallel mode, multi-step activation, and multi-color arrow reflow."
/>
