---
layout: home

hero:
  name: Kaiyang
  text: Framework-Agnostic WebGL2 Topology Engine for 10k+ Nodes
  tagline: Zero-DOM headless microkernel, WebGL2 / Canvas2D dual renderer, Macro Constellation LOD & 2.5D view, 16 modular ESM packages, and an official Vue 3 adapter—from lightweight dashboards to collaborative enterprise workbenches.
  image:
    src: /logo-hero.svg
    alt: Kaiyang Logo
  actions:
    - theme: brand
      text: Quick Start
      link: /en/guide/quick-start
    - theme: alt
      text: Browse Examples
      link: /en/examples/
    - theme: alt
      text: Live Playground
      link: /playground/?lang=en
      target: _blank
      rel: noreferrer
    - theme: alt
      text: API Reference
      link: /en/api/

features:
  - title: Progressive Modular Architecture
    details: 16 independent ESM packages with strict layering. Read-only dashboards only need @kaiyang/core + @kaiyang/scene + @kaiyang/adapter-kit + @kaiyang/vue; layouts, exporters, collaboration, and plugins load strictly on demand.
  - title: WebGL2 + Canvas2D Dual Renderer
    details: Built-in hybrid BVH spatial index and 4-level semantic LOD automatically switch large graphs to instanced WebGL2 rendering, with seamless Canvas2D fallback when GPU context is unavailable.
  - title: Orthogonal Business Zones & Nested Groups
    details: Zone swimlanes project nodes by business attributes in real time without mutating free-layout coordinates (with VPSC overlap removal); Groups support infinite nesting, zoom auto-collapse, and cross-zone fragments.
  - title: Four Edge Routers & Manual Control Points
    details: Native support for parallel curved Bézier fans, straight lines, 90° Manhattan orthogonal routing (with channel drag sliders), and relative multi-waypoint polylines with automatic border-snapping ports.
  - title: Zero-History Live Telemetry & Flow Animation
    details: LiveMetricsChannel isolates 2Hz+ monitoring metrics completely from the undo/redo stack; supports multi-stage flow animations and two-version topology structural Diff highlighting.
  - title: Microkernel Plugins & CRDT Collaboration
    details: Unified PluginHost supports custom node templates, SVG icons, commands, render layers, and context menus; ships with Yjs CRDT collaboration, N-hop pathfinding, dynamic legend filtering, and tiled high-res PNG/SVG export.
---

<script setup>
import { withBase } from 'vitepress';
</script>

## Kaiyang v3.0 in 90 Seconds

Take a quick tour of Kaiyang's zero-DOM microkernel, 10k-node WebGL2 / Canvas2D dual-engine performance, orthogonal zones and nested groups, real-time multiplayer collaboration, and private AI layout:

<div style="margin: 20px 0 36px; border-radius: 16px; overflow: hidden; border: 1px solid rgba(56, 189, 248, 0.28); box-shadow: 0 18px 48px rgba(2, 6, 23, 0.35); background: #050a14;">
  <video
    controls
    playsinline
    preload="metadata"
    :poster="withBase('/videos/Kaiyang_v3_Intro_poster.jpg')"
    style="display: block; width: 100%; height: auto; aspect-ratio: 16 / 9;"
  >
    <source :src="withBase('/videos/Kaiyang_v3_Intro.mp4')" type="video/mp4" />
    Your browser does not support HTML5 video playback. You can <a :href="withBase('/videos/Kaiyang_v3_Intro.mp4')" download>download the intro video here</a>.
  </video>
</div>

## Experience Kaiyang in 5 Minutes

Provide a declarative `TopoDocument` and mount `<TopoView>` to get pan, zoom, selection, theming, and semantic LOD out of the box:

```vue
<script setup lang="ts">
import { shallowRef } from 'vue';
import type { ElementId } from '@kaiyang/core';
import { TopoView } from '@kaiyang/vue';
import { itNetPack, createItNetDemoDocument } from '@kaiyang/preset-itnet';

const doc = createItNetDemoDocument();
const selection = shallowRef<readonly ElementId[]>([]);
</script>

<template>
  <div style="width: 100%; height: 560px">
    <TopoView
      :document="doc"
      :engine-options="{ domainPacks: [itNetPack] }"
      theme="dark"
      v-model:selection="selection"
    />
  </div>
</template>
```

::: tip Recommended Learning Path
- **New to Kaiyang**: Follow [Introduction](/en/guide/introduction) → [Quick Start](/en/guide/quick-start) → [Data Model](/en/guide/essentials/data-model).
- **Looking for ready-to-use recipes**: Jump straight into the [Examples Gallery](/en/examples/) — every demo runs live in the page with copyable Vue 3 SFC code and an interactive editor.
- **Building a read-only monitoring dashboard**: Start with [Minimal Topology & Read-Only Mode](/en/examples/basic-topology).
:::
