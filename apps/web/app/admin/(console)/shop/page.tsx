import { requireAdminActor } from "@/lib/admin-access";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { Badge, EmptyState, PageHeader, Tabs, kit, type BadgeTone } from "@/components/admin/kit";
import { formatNz } from "@/components/admin/ui";
import {
  FITS,
  SIZES,
  cancelOrder,
  getOrder,
  getProduct,
  listOrdersForAdmin,
  listProductsForAdmin,
  markCashPaidAndCollected,
  markCollected,
  markRefunded,
  saveProduct,
  setSizeChart,
  setVariantStock,
  type Order,
  type Product,
} from "@/lib/shop-db";
import { getStripe } from "@/lib/stripe";
import { publicBlobConfigured, uploadPublicImage } from "@/lib/public-blob";
import { clubMajor, clubMinor, clubMoney, clubCurrencyLower } from "@/lib/money";
import { recordAdminAction, type AuditOutcome } from "@/lib/admin-audit";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { shopDescription } from "@/lib/club-brand";
import { findVariant, sizeLabel, stockSizes } from "@/lib/shop-grid";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";

type T = Awaited<ReturnType<typeof adminText>>["t"];

export const dynamic = "force-dynamic";

// Product actions come back to the Products tab; order actions to Orders.
function back(param: "toast" | "toastError", message: string, extra = "", tab: "orders" | "products" = "orders"): never {
  redirect(`/admin/shop?${tab === "products" ? "tab=products&" : ""}${param}=${encodeURIComponent(message)}${extra}`);
}

const money = (c: number) => clubMoney(c);

/** Records the cash in Stripe (invoice paid out of band) so Financials imports it as Cash. */
async function recordCashInStripe(order: Order): Promise<string | null> {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  const stripe = getStripe();
  const customers = await stripe.customers.list({ email: order.email, limit: 1 });
  const customer = customers.data[0] ?? (await stripe.customers.create({ email: order.email, name: order.name || undefined }));
  const items = order.items.map((i) => i.label).join(", ");
  await stripe.invoiceItems.create({ customer: customer.id, amount: order.totalCents, currency: clubCurrencyLower(), description: shopDescription(items, "cash") });
  const invoice = await stripe.invoices.create({
    customer: customer.id,
    collection_method: "send_invoice",
    days_until_due: 1,
    auto_advance: false,
    pending_invoice_items_behavior: "include",
    metadata: { type: "shop", source: "cash", orderId: String(order.id), items: items.slice(0, 450), email: order.email },
  });
  const finalized = await stripe.invoices.finalizeInvoice(invoice.id!);
  await stripe.invoices.pay(finalized.id!, { paid_out_of_band: true });
  return finalized.id!;
}

async function cashCollected(orderId: number) {
  "use server";
  await requireAdminActor("/admin/shop");
  const { t } = await adminText();
  const order = await getOrder(orderId);
  if (!order || order.status !== "reserved_cash") back("toastError", t("shop_err_not_cash"));
  let invoiceId: string | null = null;
  try {
    invoiceId = await recordCashInStripe(order);
  } catch (err) {
    back("toastError", t("shop_err_stripe_cash", { error: (err as Error).message }));
  }
  await markCashPaidAndCollected(orderId, invoiceId);
  revalidatePath("/admin/shop");
  back("toast", t("shop_done_cash", { id: orderId }));
}

async function collected(orderId: number) {
  "use server";
  await requireAdminActor("/admin/shop");
  await markCollected(orderId);
  revalidatePath("/admin/shop");
  const { t } = await adminText();
  back("toast", t("shop_done_collected", { id: orderId }));
}

async function cancel(orderId: number) {
  "use server";
  await requireAdminActor("/admin/shop");
  const ok = await cancelOrder(orderId);
  revalidatePath("/admin/shop");
  const { t } = await adminText();
  if (!ok) back("toastError", t("shop_err_cancel"));
  back("toast", t("shop_done_cancel", { id: orderId }));
}

async function refund(orderId: number) {
  "use server";
  // A refund needs a code entered in the last five minutes (H8), and leaves its own audit row (H7).
  const { ctx } = await requireFreshAdminActor("/admin/shop", "shop.refund", `order:${orderId}`);
  const { t } = await adminText();
  const record = (outcome: AuditOutcome, reason?: string) => recordAdminAction(ctx, { action: "shop.refund", target: `order:${orderId}`, outcome, reason });
  const order = await getOrder(orderId);
  if (!order || !order.stripePaymentIntentId) {
    await record("refused", "not a card order");
    back("toastError", t("shop_err_card_only"));
  }
  try {
    await getStripe().refunds.create({ payment_intent: order.stripePaymentIntentId });
  } catch (err) {
    await record("failed", "the payment provider refused the refund");
    back("toastError", t("shop_err_refund", { error: (err as Error).message }));
  }
  await markRefunded(orderId);
  await record("ok");
  revalidatePath("/admin/shop");
  back("toast", t("shop_done_refund", { id: orderId }));
}

async function saveStock(productId: number, formData: FormData) {
  "use server";
  await requireFreshAdminActor("/admin/shop", "shop.stock_saved", `product:${productId}`);
  const { t } = await adminText();
  const product = await getProduct(productId);
  if (!product) back("toastError", t("shop_err_no_product"), "", "products");
  let changed = 0;
  for (const v of product.variants) {
    const raw = formData.get(`stock_${v.id}`);
    if (raw === null || raw === "") continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) continue;
    if (n !== v.stock) {
      await setVariantStock(v.id, n);
      changed++;
    }
  }
  revalidatePath("/admin/shop");
  revalidatePath("/profile");
  back("toast", changed ? t(changed === 1 ? "shop_stock_one" : "shop_stock_many", { n: changed }) : t("shop_stock_none"), "", "products");
}

async function saveProductAction(productId: number | null, formData: FormData) {
  "use server";
  await requireFreshAdminActor("/admin/shop", "shop.product_saved", `product:${productId ?? "new"}`);
  const { t } = await adminText();
  const nameEn = String(formData.get("nameEn") ?? "").trim();
  const price = Number(formData.get("price"));
  if (!nameEn || !Number.isFinite(price) || price <= 0) back("toastError", t("shop_err_name_price"), "", "products");
  const existing = productId ? await getProduct(productId) : null;
  let images = String(formData.get("images") ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const upload = formData.get("upload");
  if (upload instanceof File && upload.size > 0) {
    try {
      images = [...images, await uploadPublicImage(upload, "shop")];
    } catch (err) {
      back("toastError", (err as Error).message, "", "products");
    }
  }
  const id = await saveProduct({
    id: productId ?? undefined,
    nameEn,
    nameVi: String(formData.get("nameVi") ?? "").trim(),
    descEn: String(formData.get("descEn") ?? "").trim(),
    descVi: String(formData.get("descVi") ?? "").trim(),
    priceCents: clubMinor(price),
    hasFit: formData.get("hasFit") === "on",
    hasSizes: formData.get("hasSizes") === "on",
    active: formData.get("active") === "on",
    sort: Number(formData.get("sort") ?? existing?.sort ?? 0) || 0,
    images,
  });
  revalidatePath("/admin/shop");
  revalidatePath("/profile");
  back("toast", t(productId ? "shop_product_saved" : "shop_product_added"), `#product-${id}`, "products");
}

async function uploadSizeChart(productId: number, fit: "men" | "women", formData: FormData) {
  "use server";
  await requireAdminActor("/admin/shop");
  const { t } = await adminText();
  const file = formData.get("chart");
  if (!(file instanceof File) || file.size === 0) back("toastError", t("shop_err_choose_image"), "", "products");
  let url: string;
  try {
    url = await uploadPublicImage(file, `size-charts/${productId}`);
  } catch (err) {
    back("toastError", (err as Error).message, "", "products");
  }
  await setSizeChart(productId, fit, url);
  revalidatePath("/admin/shop");
  back("toast", t(fit === "men" ? "shop_chart_men_up" : "shop_chart_women_up"), "", "products");
}

async function removeSizeChart(productId: number, fit: "men" | "women") {
  "use server";
  await requireAdminActor("/admin/shop");
  await setSizeChart(productId, fit, null);
  revalidatePath("/admin/shop");
  const { t } = await adminText();
  back("toast", t("shop_chart_removed"), "", "products");
}

const STATUS: Record<string, { label: AdminKey; tone: BadgeTone }> = {
  reserved_cash: { label: "shop_st_reserved_cash", tone: "warn" },
  paid: { label: "shop_st_paid", tone: "good" },
  collected: { label: "shop_st_collected", tone: "default" },
  cancelled: { label: "shop_st_cancelled", tone: "default" },
  expired: { label: "shop_st_expired", tone: "default" },
  refunded: { label: "shop_st_refunded", tone: "bad" },
};

function StockGrid({ product, t }: { product: Product; t: T }) {
  const fits: string[] = product.hasFit ? [...FITS] : ["unisex"];
  const sizes = stockSizes(product.hasSizes, SIZES);
  const find = (fit: string, size: string) => findVariant(product.variants, fit, size);
  return (
    <form action={saveStock.bind(null, product.id)}>
      <div className={adminStyles.tableWrap}>
        <table style={{ borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ padding: "6px 8px", textAlign: "left" }}></th>
              {sizes.map((s) => (
                <th key={s} style={{ padding: "6px 8px", textAlign: "center" }}>
                  {sizeLabel(s, t("shop_one_size"))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fits.map((fit) => (
              <tr key={fit} style={{ borderTop: "1px solid #eee" }}>
                <th style={{ padding: "6px 8px", textAlign: "left" }}>{fit === "men" ? t("shop_mens") : fit === "women" ? t("shop_womens") : t("shop_stock")}</th>
                {sizes.map((size) => {
                  const v = find(fit, size);
                  if (!v) return <td key={size} style={{ padding: "6px 8px" }} />;
                  const low = v.available <= 2;
                  return (
                    <td key={size} style={{ padding: "6px 8px", textAlign: "center", background: low ? "#fff7ed" : undefined }}>
                      <input
                        name={`stock_${v.id}`}
                        type="number"
                        min={v.reserved}
                        defaultValue={v.stock}
                        inputMode="numeric"
                        className={kit.input} style={{ width: 64, textAlign: "center" }}
                        aria-label={t("shop_stock_aria", { fit: fit === "men" ? t("shop_mens") : fit === "women" ? t("shop_womens") : t("shop_stock"), size: sizeLabel(size, t("shop_one_size")) })}
                      />
                      <div style={{ fontSize: 11, color: "#888", marginTop: 3, whiteSpace: "nowrap" }}>
                        {v.reserved > 0 ? `${t("shop_n_reserved", { n: v.reserved })} · ` : ""}
                        {t("shop_n_sold", { n: v.sold })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ color: "#888", fontSize: 12, margin: "6px 0 10px" }}>
        {t("shop_stock_note")}
      </p>
      <SubmitButton loadingText={t("common_saving")} className={kit.btn}>
        {t("shop_save_stock")}
      </SubmitButton>
    </form>
  );
}

function ProductForm({ product, t }: { product: Product | null; t: T }) {
  return (
    <form action={saveProductAction.bind(null, product?.id ?? null)} style={{ display: "grid", gap: 8, maxWidth: 640 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <input name="nameEn" defaultValue={product?.nameEn} placeholder={t("set_f_name_en")} required className={kit.input} />
        <input name="nameVi" defaultValue={product?.nameVi} placeholder={t("set_f_name_vi")} className={kit.input} />
      </div>
      <textarea name="descEn" defaultValue={product?.descEn} placeholder={t("set_f_desc_en")} rows={3} className={kit.input} style={{ fontFamily: "inherit" }} />
      <textarea name="descVi" defaultValue={product?.descVi} placeholder={t("set_f_desc_vi")} rows={3} className={kit.input} style={{ fontFamily: "inherit" }} />
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
        <label>
          {t("shop_price")} <input name="price" type="number" step="0.01" min="0.5" defaultValue={product ? clubMajor(product.priceCents) : ""} required className={kit.input} style={{ width: 90 }} />
        </label>
        <label>
          {t("shop_display_order")} <input name="sort" type="number" defaultValue={product?.sort ?? 0} className={kit.input} style={{ width: 60 }} />
        </label>
        <label>
          <input name="hasFit" type="checkbox" defaultChecked={product?.hasFit ?? true} /> {t("shop_has_fit")}
        </label>
        <label>
          <input name="hasSizes" type="checkbox" defaultChecked={product?.hasSizes ?? true} /> {t("shop_has_sizes")}
        </label>
        <label>
          <input name="active" type="checkbox" defaultChecked={product?.active ?? true} /> {t("shop_on_sale")}
        </label>
      </div>
      <label style={{ fontSize: 13 }}>
        {t("shop_photos")}
        <textarea name="images" defaultValue={product?.images.join("\n")} rows={3} className={kit.input} style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} />
      </label>
      {publicBlobConfigured() ? (
        <label style={{ fontSize: 13 }}>
          {t("shop_add_photo")} <input name="upload" type="file" accept="image/*" />
        </label>
      ) : (
        <p style={{ fontSize: 12, color: "#888", margin: 0 }}>{t("shop_uploads_off")}</p>
      )}
      <div>
        <SubmitButton loadingText={t("common_saving")} className={kit.btn}>
          {product ? t("shop_save_product") : t("shop_add_product")}
        </SubmitButton>
      </div>
    </form>
  );
}

export default async function ShopAdminPage({ searchParams }: { searchParams: Promise<{ tab?: string; orders?: string; edit?: string }> }) {
  const { tab: tabParam, orders: rawFilter, edit } = await searchParams;
  const { t } = await adminText();
  const filter = rawFilter === "collected" || rawFilter === "all" ? rawFilter : "open";
  const tab = tabParam === "products" || edit ? "products" : "orders";
  if (!process.env.POSTGRES_URL) {
    return (
      <div className={adminStyles.page}>
        <PageHeader title={t("nav_shop")} />
        <EmptyState>{t("play_no_db")}</EmptyState>
      </div>
    );
  }
  const [products, orders, toHandOver] = await Promise.all([listProductsForAdmin(), listOrdersForAdmin(filter), listOrdersForAdmin("open")]);
  const editing = edit === "new" ? "new" : Number(edit) || null;

  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={t("nav_shop")}
        subtitle={t("shop_subtitle")}
        actions={
          tab === "orders" ? (
            <a href={`/api/admin/shop/export?orders=${filter}`} className={kit.btnSecondary}>
              {t("fin_export")}
            </a>
          ) : (
            <AdminLink href="/admin/shop?tab=products&edit=new#new" className={kit.btn}>
              {t("shop_add_a_product")}
            </AdminLink>
          )
        }
      />
      <Tabs
        label={t("nav_shop")}
        current={tab}
        items={[
          { key: "orders", label: t("shop_tab_orders"), href: "/admin/shop", count: toHandOver.length },
          { key: "products", label: t("shop_tab_products"), href: "/admin/shop?tab=products", count: products.length },
        ]}
      />

      {tab === "orders" && (
        <>
          <nav className={kit.rowActions} aria-label={t("shop_tab_orders")} style={{ marginBottom: 12 }}>
            {(["open", "collected", "all"] as const).map((f) => (
              <AdminLink key={f} href={f === "open" ? "/admin/shop" : `/admin/shop?orders=${f}`} current={f === filter} className={f === filter ? kit.btn : kit.btnSecondary}>
                {f === "open" ? t("shop_f_open") : f === "collected" ? t("shop_st_collected") : t("shop_f_all")}
              </AdminLink>
            ))}
          </nav>
          {orders.length === 0 ? (
            <EmptyState>{filter === "open" ? t("shop_none_open") : t("shop_none")}</EmptyState>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {orders.map((o) => {
                const st = STATUS[o.status] ? { label: t(STATUS[o.status].label), tone: STATUS[o.status].tone } : { label: o.status, tone: "default" as BadgeTone };
                return (
                  <div key={o.id} className={kit.section} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 0 }}>
                    <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>
                        #{o.id} · {o.name || o.email} <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                      <div style={{ fontSize: 14, color: "#444", marginTop: 2 }}>
                        {o.items.map((i) => i.label).join(", ")} · {money(o.totalCents)}
                      </div>
                      <div className={kit.muted} style={{ marginTop: 2 }}>
                        {t("shop_ordered", { when: formatNz(o.createdAt, true) })}
                        {o.status === "reserved_cash" && o.holdExpiresAt ? ` · ${t("shop_reserved_until", { when: formatNz(o.holdExpiresAt, true) })}` : ""}
                        {o.collectedAt ? ` · ${t("shop_collected_on", { when: formatNz(o.collectedAt) })}` : ""}
                      </div>
                    </div>
                    <div className={kit.rowActions}>
                      {o.status === "reserved_cash" && (
                        <>
                          <form action={cashCollected.bind(null, o.id)}>
                            <SubmitButton
                              className={kit.btn}
                              loadingText={t("common_saving")}
                              confirmMessage={t("shop_confirm_cash", { amount: money(o.totalCents), who: o.name || o.email })}
                            >
                              {t("shop_took_cash")}
                            </SubmitButton>
                          </form>
                          <form action={cancel.bind(null, o.id)}>
                            <SubmitButton className={kit.btnSecondary} loadingText={t("shop_cancelling")} confirmMessage={t("shop_confirm_cancel")}>
                              {t("shop_cancel_reservation")}
                            </SubmitButton>
                          </form>
                        </>
                      )}
                      {o.status === "paid" && (
                        <form action={collected.bind(null, o.id)}>
                          <SubmitButton className={kit.btn} loadingText={t("common_saving")} confirmMessage={t("shop_confirm_handed", { who: o.name || o.email })}>
                            {t("shop_handed_over")}
                          </SubmitButton>
                        </form>
                      )}
                      {(o.status === "paid" || o.status === "collected") && o.method === "card" && (
                        <form action={refund.bind(null, o.id)}>
                          <SubmitButton className={kit.btnDanger} loadingText={t("shop_refunding")} confirmMessage={t("shop_confirm_refund", { amount: money(o.totalCents), who: o.name || o.email })}>
                            {t("shop_refund")}
                          </SubmitButton>
                        </form>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === "products" && (
        <>
          {editing === "new" && (
            <section className={kit.section} id="new">
              <h2 className={kit.sectionTitle}>{t("shop_new_product")}</h2>
              <ProductForm product={null} t={t} />
            </section>
          )}
          {products.length === 0 && editing !== "new" ? <EmptyState>{t("shop_no_products")}</EmptyState> : null}
          {products.map((p) => (
            <section key={p.id} id={`product-${p.id}`} className={kit.section}>
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap" }}>
                {p.images[0] && <img src={p.images[0]} alt="" width={96} height={96} style={{ objectFit: "cover", borderRadius: 8, background: "#eee" }} />}
                <div style={{ flex: 1, minWidth: 200 }}>
                  <h2 className={kit.sectionTitle} style={{ marginBottom: 4 }}>
                    {p.nameEn} {!p.active && <Badge>{t("shop_not_on_sale")}</Badge>} {p.active && p.available === 0 && <Badge tone="bad">{t("shop_sold_out")}</Badge>}
                  </h2>
                  <div className={kit.muted} style={{ fontSize: 13 }}>
                    {money(p.priceCents)} · {t("shop_n_available", { n: p.available })} · {t("shop_n_sold", { n: p.variants.reduce((sum, v) => sum + v.sold, 0) })}
                  </div>
                  <AdminLink
                    href={editing === p.id ? "/admin/shop?tab=products" : `/admin/shop?tab=products&edit=${p.id}#product-${p.id}`}
                    className={kit.btnSecondary}
                    style={{ marginTop: 8 }}
                  >
                    {editing === p.id ? t("shop_close_editor") : t("shop_edit_details")}
                  </AdminLink>
                </div>
              </div>
              {editing === p.id && (
                <div style={{ marginTop: 12 }}>
                  <h3 style={{ fontSize: 14, margin: "0 0 6px" }}>{t("shop_details")}</h3>
                  <ProductForm product={p} t={t} />
                </div>
              )}
              <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>{t("shop_sizes_stock")}</h3>
              <StockGrid product={p} t={t} />
              {p.hasFit && (
                <>
                  <h3 style={{ fontSize: 14, margin: "16px 0 6px" }}>{t("shop_size_charts")}</h3>
                  <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                    {(["men", "women"] as const).map((fit) => {
                      const url = fit === "men" ? p.sizeChartMen : p.sizeChartWomen;
                      return (
                        <div key={fit} style={{ fontSize: 13 }}>
                          <strong>{fit === "men" ? t("shop_mens") : t("shop_womens")}:</strong>{" "}
                          {url ? (
                            <>
                              <a href={url} target="_blank" rel="noopener">
                                {t("shop_view")}
                              </a>{" "}
                              <form action={removeSizeChart.bind(null, p.id, fit)} style={{ display: "inline" }}>
                                <SubmitButton className={kit.btnSecondary} loadingText={t("shop_removing")} confirmMessage={t("shop_confirm_remove_chart")}>
                                  {t("play_remove")}
                                </SubmitButton>
                              </form>
                            </>
                          ) : (
                            <span className={kit.muted}>{t("shop_chart_none")}</span>
                          )}
                          {publicBlobConfigured() && (
                            <form action={uploadSizeChart.bind(null, p.id, fit)} style={{ display: "flex", gap: 6, marginTop: 6 }}>
                              <input name="chart" type="file" accept="image/*" required />
                              <SubmitButton className={kit.btnSecondary} loadingText={t("shop_uploading")}>
                                {t("shop_upload")}
                              </SubmitButton>
                            </form>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
