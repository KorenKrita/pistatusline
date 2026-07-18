import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * pistatusline — a customizable status line for the pi coding agent.
 *
 * This is a port of ccstatusline (https://github.com/sirmalloc/ccstatusline),
 * MIT © 2025 Matthew Breedlove. See NOTICE for attribution.
 *
 * Skeleton entry point. The footer wiring (ctx.ui.setFooter) and the ported
 * renderer/widgets are added in later steps. This placeholder intentionally
 * registers nothing so it cannot replace a footer already in use during
 * development.
 */
export default function pistatusline(_pi: ExtensionAPI): void {
  // TODO(port): on "session_start" (tui mode only), build a RenderContext from
  // the pi ctx (model, context usage, session usage, cwd, git) and register
  // ctx.ui.setFooter(...) using the ported rendering engine + widget manifest.
}
