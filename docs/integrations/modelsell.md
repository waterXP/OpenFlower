# Modelsell / new-api integration

This integration is optional. Local email/password administration and provider configuration do not require an SSO client secret. User-supplied Modelsell credentials are encrypted with `MODELSELL_CREDENTIAL_ENCRYPTION_KEY`; production requires this key even when SSO is disabled. Keep it stable across releases.

Configure these API variables when enabling SSO:

```dotenv
MODELSELL_SSO_BASE_URL=https://your-new-api.example.com
MODELSELL_SSO_CLIENT_SECRET=<same-long-random-secret-as-new-api>
MODELSELL_SSO_CALLBACK_URL=http://localhost:12002/auth/modelsell/callback
MODELSELL_SSO_CALLBACK_URLS=http://localhost:12002/auth/modelsell/callback
```

Modelsell SSO uses a 60-second one-time authorization code. Configure the callback URL exactly in new-api's `OPENMOSAIC_SSO_REDIRECT_URIS`, and use the same random secret for new-api `OPENMOSAIC_SSO_CLIENT_SECRET` and OpenFlower `MODELSELL_SSO_CLIENT_SECRET`. The browser redirect carries only `code` and `state`; API keys are exchanged server-to-server.

For a custom ModelSell or new-api deployment in production, add its HTTPS origin to the API's comma-separated `OPENFLOWER_MODELSELL_ORIGINS` setting. SSO exchange, model requests, and supplier management use this operator-approved origin list when sending credentials.

For an agent that uses its main site's SSO, verify the agent domain is active and served by that deployment. Add the exact HTTPS origin (for example, `https://agent.example.com`) to `OPENFLOWER_MODELSELL_ORIGINS` for credentials and to `OPENFLOWER_MODELSELL_AGENT_ORIGINS` for workspace supplier access. Both settings accept comma-separated origins without trailing slashes. Restart the API after changes. Keep the SSO client secret on the main site. Only the agent's origin-bound identity can use its workspace grant, and approval does not extend to subdomains or `www` aliases. Remove the origin from both lists before retiring or transferring the domain.

Both callback and embedded sign-in reuse an existing authorized OpenFlower session when its signed JWT, expiry, active Redis token, account status, and bound ModelSell identity all match. Returning to AI Creation then opens the page without another authorization dialog or extending the session lifetime. First sign-in, an expired or revoked session, and a different ModelSell identity require explicit approval. While consent is pending, the identity and API key are encrypted in Redis for up to five minutes, and the browser receives an opaque consent token plus the account details shown in the dialog. Only `POST /api/auth/modelsell/consent` with `consent: true` completes a new authorization; cancelling consumes the pending token without creating an account. Deploy the web and API changes together; no new-api protocol or database schema change is needed.

The matching ModelSell integration creates or reuses a separate **OpenFlower** workspace for each user, with the description **专为 OpenFlower AI 创作平台使用，请勿删除**, and places the SSO-managed model key in that workspace. Existing SSO tokens are associated on the next sign-in without recreating the token or changing its quota. Workspace and key creation commit together; this requires the corresponding `modelsell-api` backend update.

SSO users can choose a supplier beside the chat model selector, or below the model selector in creation pages and canvas panels. The dropdown filters suppliers by the selected model and lists the upstream's four smart routing strategies with their names and descriptions: balanced automatic, price first, speed first, and success rate first. Strategy changes keep the same API key and preserve its quota, access restrictions, and existing excluded suppliers; legacy auto keys keep their policy until the user explicitly chooses a strategy. Selection immediately switches routing on the bound model API key and updates the other open panels; switching blocks new generation submissions until the result is known. **模型配置 → 供应商与价格** remains available for detailed model prices with account and model discounts. SSO hands off two separate credentials: a model API key for generation, and a 30-day `nap_` management token bound to that user's **OpenFlower workspace ID** with only `openflower_supplier:read` and `openflower_supplier:write`. Both are encrypted independently in OpenFlower; the browser receives neither credential. Users can revoke or reduce the grant in ModelSell's security settings. Revoked grants are never reactivated with the same secret.

Supplier management authenticates with the workspace management token. Both sides verify user ownership, the SSO identity and workspace ID. The grant only permits reading the supplier catalog and changing routing on the exact SSO-bound model key; general key management, secret access, account settings and workspace policies are outside its scope. Switching preserves the key's quota, expiry, IP rules and model restrictions. Refreshing suppliers synchronizes ModelSell's actual selection into OpenFlower under the same account lock used for switching. Shared canvas collaborators cannot change their personal key as a substitute for the team owner's routing. Manual keys cannot manage suppliers. Changing an SSO API address or model key removes the local management grant. Credentials only go to configured SSO origins, without redirects.

ModelSell's independent audit table records grant issuance, key management, supplier changes, workspace-token reads and rejected operations with the actor, workspace, token fingerprint, target, result, request ID and IP. Credential plaintext and request/response bodies are excluded. Workspace scoping is immutable on an issued management token. User-created workspace grants require a security proof bound to the chosen workspace; changing scope requires a new grant. New or replaced SSO management grants require explicit OpenFlower consent even when an existing login session can otherwise be reused.

Deploy the matching ModelSell backend first; if it uses the standalone user frontend proxy, rebuild and deploy it too for the new API allowlist and workspace-selector UI. ModelSell's normal schema migration adds the workspace field and SSO grant binding. Deploy the OpenFlower API and web together, with `AddModelsellSupplierGroup1794182400000` adding the supplier selection and encrypted management-grant fields (production startup runs migrations automatically). No new server secrets are needed. Existing users re-enter through ModelSell and approve the workspace grant. Dynamic/media/cache charges follow the actual ModelSell bill. Switching groups may stop queued tasks using the previous group; resubmit after reviewing the new price. Existing custom routing remains until explicitly changed.

To authorize a new-api deployment for embedded AI Creation, open OpenFlower Admin's standalone **OpenFlower 配置 → 代理站点授权** menu, add its main-site Origin, generate/copy the plaintext authorization code, and set that value as `OPENMOSAIC_SSO_CLIENT_SECRET` on the matching new-api deployment. The configured root domain, its `www` hostname, and verified agent domains served by that same new-api deployment automatically share authorization. OpenFlower exchanges an agent-domain ticket only through the configured main-site Origin, so the authorization code is never sent to an unconfigured domain. Each deployment must also include the exact OpenFlower callback URL in `OPENMOSAIC_SSO_REDIRECT_URIS`. The iframe flow uses a 60-second single-use browser ticket; the long-lived authorization code is exchanged only between servers.

Compatibility identifiers `OPENMOSAIC_*` and `/api/integrations/openmosaic/*` are protocol contracts. Do not rename them without coordinating both applications.

## Latest image models

The image workspace and canvas support these exact Modelsell model identifiers for text-to-image generation and reference-image editing:

| Model ID | Output sizes | Reference images | Platform price setting |
| --- | --- | --- | --- |
| `gemini-nano-banana-2.1` | 1K, 2K, 4K | Up to 14 | `imgNanoBanana21Price` |
| `dola-seedream-5-0-flash-260915` | 1K, 1.5K, 2K | Up to 10 | `imgSeedream50FlashPrice` |
| `dola-seedream-5-0-pro-260628` | 1K, 1.5K, 2K | Up to 10 | `imgSeedream50ProPrice` |

The `SeedLatestImageModels1791331200000` migration adds enabled, visible image display configurations with their supported ratios, sizes and reference limits. Existing administrator configurations are preserved. Production runs migrations on startup; local development can run `pnpm --filter @openflower/api migration:run` after building the API. Set each model's platform points in **AI 图片配置 → 最新图像模型积分配置**, and ensure the Modelsell credential or configured provider channel has access to the exact model ID.

Requests use `/v1/images/generations` with the model ID preserved. Nano Banana 2.1 uses `resolution` and `aspect_ratio`; Seedream 5.0 Flash/Pro use an explicit pixel `size` for the selected size and ratio, avoiding older gateway resolution tables. Ordinary Seedream generation returns one image per request. Its default size is 2K; Nano Banana 2.1 defaults to 1K.

### Seedream editing and layers

Both Seedream models expose advanced controls in the image workspace and canvas:

- **Interactive editing:** use the canvas region selection and an instruction, or provide an annotated reference image. Region coordinates are normalized to 0–1000 and passed in a `<bbox>` tag. Existing point selections can identify a subject with `<point>` tags. Coordinate tags supplied directly in the prompt are preserved.
- **Layer decomposition:** enable the layer control and provide a reference image. `layer_decomposition: true` returns the base plus transparent PNG layers; choose `auto`, 1K, 1.5K or 2K. Pixel dimensions and aspect-ratio overrides are omitted in this mode. Every layer is stored, including `z_index`, `bounding_box`, name and description. The canvas creates a group of independent image nodes for further editing; their original placement metadata remains available on each node. In the image workspace, open the result details to browse every layer and download the currently selected original file without recompressing its transparent PNG.
- **Transparent background:** select `transparent` with exactly one reference image that already contains an alpha channel. Output uses PNG. Opaque/JPEG input is rejected by the provider.
- **Prompt optimization:** both models support `standard`; Pro also supports `fast`.
- **Watermark:** the switch forwards the explicit boolean, including `false`.

URL and Base64 responses retain all output images. Platform points follow the existing per-request charge; Modelsell provider billing follows its usage, which may include multiple generated layers. Provider errors in individual output items are treated as task failures rather than silently dropping a layer. Existing model display metadata remains intact when upgrading or rolling back the migration.

Provider contracts: [Google Nano Banana 2.1](https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1), [BytePlus image generation API](https://docs.byteplus.com/en/docs/modelark/image-generation-api).

Modelsell advanced request and response examples: [Seedream 5.0](https://modelsell.cc/zh/docs/api-reference/image/seedream-5).

## GPT Image 2.6

`gpt-image-2.6-sunburst` and `gpt-image-2.6-flare` use the complete model IDs for generation and reference-image editing. The `SeedGptImage26Models1793923200000` migration registers both models without overwriting existing administrator display settings. Both share the GPT Image 2 / 2.5 / 2.6 channel and base platform points configuration (`imgGptImage2Url`, `imgGptImage2Token`, `imgGptImage2Price`); 2.6 tasks charge `n × imgGptImage2Price`, with the original charge refunded on failure. Modelsell BYOK credentials continue to select the user's configured gateway. Configure access to these exact model IDs before enabling them for users.

See [GPT Image 2.6 integration](./gpt-image-2.6.md) for parameters, output restrictions, and queue behavior. The implementation contract follows the local `modelsell-docs/content/docs/zh/api-reference/image/gpt-image-2-6.mdx` document dated 2026-11-06.

Apply `ExpandImageRequestStorage1793923300000` together with the model catalog migration to retain long prompts and Base64 references; the schema change expands text capacity and preserves existing data and column attributes.
