<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep voucher splitting and shift aggregation in the browser-safe payment-totals module so POS, exports and local/remote summaries share financial rules.
- Confirm payment after durable local receipt storage and synchronize in the background so network latency never blocks the cashier.
- Cashier shift controls use the offline-capable client shift service on web and packaged apps so unsent receipts are included at closing.
- Shared UI accesses the client-only shift service through createClientOnlyFn wrappers with dynamic imports in shift-controls so SSR never imports browser-only modules.
- Preserve original receipt timestamps during synchronization and replace pending cache entries atomically with server IDs so offline sales stay in their original shifts and remain visible.
- Use the shared page-head helper for content route metadata so every screen has a distinct title and social description.
- Deduplicate POS catalog refreshes with a user-scoped QueryClient cache while rendering IndexedDB data immediately, so navigation does not refetch the same catalog.
- Load spreadsheet code and dashboard receipt items only when exporting, so reports do not block the initial dashboard.
- Use the server-only paginated window-sales reader for shift and schedule lists; it batches reads without changing time-window assignment or financial aggregation.
- Android releases must verify the signed release APK before publishing; never substitute debug or unsigned packages, so updates preserve installation identity.
