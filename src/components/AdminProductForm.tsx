"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { useDict } from "@/components/LocaleProvider";
import type { ProductField, ProductFieldErrors } from "@/lib/product-input";
import { uploadAdminImage } from "@/lib/upload-client";

type ProductSeed = {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  usesAccountStock: boolean;
  accessDays: number | null;
  deliveryMinutes: number | null;
  supportTerms: string | null;
  isSubscription: boolean;
  active: boolean;
  imageUrl: string | null;
  stock: number | null;
  lowStockThreshold: number;
  sortOrder: number;
};

export function AdminProductForm({ product }: { product?: ProductSeed }) {
  const zh = useDict();
  const router = useRouter();
  const prefix = product?.id ?? "new";
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [priceYuan, setPriceYuan] = useState(product ? (product.priceCents / 100).toFixed(2) : "9.90");
  const [stockEdit, setStockEdit] = useState<{ value: string; expected: number | null } | null>(null);
  const savedStock = product?.stock ?? null;
  const stock = stockEdit?.value ?? (savedStock === null ? "" : String(savedStock));
  const [lowStockThreshold, setLowStockThreshold] = useState(String(product?.lowStockThreshold ?? 5));
  const [sortOrder, setSortOrder] = useState(String(product?.sortOrder ?? 0));
  const [imageUrl, setImageUrl] = useState(product?.imageUrl ?? "");
  const [usesAccountStock, setUsesAccountStock] = useState(product?.usesAccountStock ?? false);
  const [accessDays, setAccessDays] = useState(product?.accessDays?.toString() ?? "");
  const [deliveryMinutes, setDeliveryMinutes] = useState(product?.deliveryMinutes?.toString() ?? "");
  const [supportTerms, setSupportTerms] = useState(product?.supportTerms ?? "");
  const [isSubscription, setIsSubscription] = useState(product?.isSubscription ?? false);
  const [active, setActive] = useState(product?.active ?? true);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ProductFieldErrors>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function field(id: string) {
    return `${prefix}-${id}`;
  }

  function fieldAttributes(key: ProductField, id = field(key)) {
    return {
      id,
      name: key,
      "aria-invalid": fieldErrors[key] ? true : undefined,
      "aria-describedby": fieldErrors[key] ? field(`${key}-error`) : undefined,
    };
  }

  function fieldMessage(key: ProductField) {
    const message = fieldErrors[key];
    return message ? <p id={field(`${key}-error`)} className="field-error">{message}</p> : null;
  }

  function clearFieldError(key: ProductField) {
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function onFieldChange(key: ProductField, update: (value: string) => void) {
    return (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      update(event.currentTarget.value);
      clearFieldError(key);
    };
  }

  function showFieldErrors(form: HTMLFormElement, errors: ProductFieldErrors) {
    setFieldErrors(errors);
    const first = Array.from(form.elements).find((control) =>
      (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)
      && !control.disabled && Object.hasOwn(errors, control.name));
    if (first instanceof HTMLElement) {
      // Let React associate the inline error before moving focus.
      requestAnimationFrame(() => {
        if (!first.isConnected) return;
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: "center", inline: "nearest" });
      });
    }
  }

  return (
    <form
      className="card stack"
      style={{ padding: "1.25rem" }}
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        setError("");
        setFieldErrors({});
        setMessage("");
        const { required, invalid } = zh.admin.productErrors;
        const errors: ProductFieldErrors = {};
        if (!name.trim()) errors.name = required.name;
        if (!description.trim()) errors.description = required.description;
        const price = Number(priceYuan);
        if (!priceYuan.trim()) errors.priceCents = required.priceCents;
        else if (!Number.isFinite(price) || price <= 0) errors.priceCents = invalid.priceCents;
        const sort = Number(sortOrder);
        if (!Number.isInteger(sort)) errors.sortOrder = invalid.sortOrder;
        const stockValue = stock.trim() ? Number(stock) : null;
        if (!usesAccountStock && stockValue !== null && (!Number.isInteger(stockValue) || stockValue < 0)) {
          errors.stock = invalid.stock;
        }
        const thresholdValue = Number(lowStockThreshold);
        if (!Number.isInteger(thresholdValue) || thresholdValue < 0) {
          errors.lowStockThreshold = invalid.lowStockThreshold;
        }
        for (const key of ["accessDays", "deliveryMinutes"] as const) {
          const input = form.elements.namedItem(key);
          if (input instanceof HTMLInputElement && input.validity.badInput) errors[key] = invalid[key];
        }
        if (Object.keys(errors).length) {
          showFieldErrors(form, errors);
          return;
        }
        setBusy(true);
        try {
          const payload = {
            name: name.trim(),
            description: description.trim(),
            priceCents: Math.round(price * 100),
            isSubscription,
            usesAccountStock,
            accessDays: accessDays.trim() ? Number(accessDays) : null,
            deliveryMinutes: deliveryMinutes.trim() ? Number(deliveryMinutes) : null,
            supportTerms: supportTerms.trim() || null,
            active,
            imageUrl: imageUrl.trim(),
            ...(usesAccountStock
              ? {}
              : !product
                ? { stock: stockValue }
              : stockEdit && stockValue !== stockEdit.expected
                ? { stock: stockValue, expectedStock: stockEdit.expected }
                : {}),
            lowStockThreshold: thresholdValue,
            sortOrder: sort,
          };
          const res = await fetch(product ? `/api/admin/products/${product.id}` : "/api/admin/products", {
            method: product ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            if (res.status === 400 && data.fieldErrors && Object.keys(data.fieldErrors).length) {
              showFieldErrors(form, data.fieldErrors);
              return;
            }
            if (res.status === 409 && data.code === "STOCK_CHANGED") {
              setStockEdit(null);
              router.refresh();
            }
            setError(typeof data.error === "string" && data.error ? data.error : zh.admin.actionFailed);
            return;
          }
          setStockEdit(null);
          if (!product) {
            setName("");
            setDescription("");
            setImageUrl("");
            setUsesAccountStock(false);
            setAccessDays("");
            setDeliveryMinutes("");
            setSupportTerms("");
            setLowStockThreshold("5");
            setSortOrder("0");
            setIsSubscription(false);
            setActive(true);
          }
          setMessage(zh.common.saved);
          router.refresh();
        } catch {
          setError(zh.common.requestFailed);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{product ? zh.admin.edit : zh.admin.newProduct}</h2>
      <div>
        <label className="label" htmlFor={field("name")}>{zh.admin.name}</label>
        <input {...fieldAttributes("name")} className="input" required value={name} onChange={onFieldChange("name", setName)} />
        {fieldMessage("name")}
      </div>
      <div>
        <label className="label" htmlFor={field("description")}>{zh.admin.description}</label>
        <textarea {...fieldAttributes("description")} className="textarea" required value={description} onChange={onFieldChange("description", setDescription)} />
        {fieldMessage("description")}
      </div>
      <div className="filter-bar" style={{ padding: 0 }}>
        <div>
          <label className="label" htmlFor={field("price")}>{zh.admin.priceYuan}</label>
          <input {...fieldAttributes("priceCents", field("price"))} className="input" inputMode="decimal" required value={priceYuan} onChange={onFieldChange("priceCents", setPriceYuan)} />
          {fieldMessage("priceCents")}
        </div>
        <div>
          <label className="label" htmlFor={field("stock")}>{zh.admin.stock}</label>
          <input {...fieldAttributes("stock")} className="input" inputMode="numeric" value={stock} disabled={usesAccountStock} placeholder={zh.admin.stockHint} onChange={onFieldChange("stock", (value) => {
            setStockEdit((previous) => ({ value, expected: previous ? previous.expected : savedStock }));
          })} />
          {fieldMessage("stock")}
        </div>
        <div>
          <label className="label" htmlFor={field("threshold")}>{zh.admin.lowStockThreshold}</label>
          <input {...fieldAttributes("lowStockThreshold", field("threshold"))} className="input" inputMode="numeric" required value={lowStockThreshold} onChange={onFieldChange("lowStockThreshold", setLowStockThreshold)} />
          {fieldMessage("lowStockThreshold")}
          <p className="muted" style={{ margin: "0.35rem 0 0" }}>{zh.admin.lowStockThresholdHint}</p>
        </div>
        <div>
          <label className="label" htmlFor={field("sort")}>{zh.admin.sortOrder}</label>
          <input {...fieldAttributes("sortOrder", field("sort"))} className="input" inputMode="numeric" required value={sortOrder} onChange={onFieldChange("sortOrder", setSortOrder)} />
          {fieldMessage("sortOrder")}
        </div>
      </div>
      <div>
        <label className="label" htmlFor={field("file")}>{zh.admin.imageUpload}</label>
        <input
          id={field("file")}
          className="input"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (file.size > 5 * 1024 * 1024) {
              setError(zh.admin.uploadInvalid);
              return;
            }
            setError("");
            setBusy(true);
            void uploadAdminImage(file, "product")
              .then((url) => {
                setImageUrl(url);
                clearFieldError("imageUrl");
              })
              .catch((uploadError: unknown) => {
                setError(uploadError instanceof Error && uploadError.message ? uploadError.message : zh.admin.uploadFailed);
              })
              .finally(() => setBusy(false));
          }}
        />
        <label className="label" htmlFor={field("image")} style={{ marginTop: "0.75rem" }}>{zh.admin.image}</label>
        <input {...fieldAttributes("imageUrl", field("image"))} className="input" value={imageUrl} placeholder="/uploads/products/example.webp" onChange={onFieldChange("imageUrl", setImageUrl)} />
        {fieldMessage("imageUrl")}
        <p className="muted" style={{ margin: "0.35rem 0 0", fontSize: "0.85rem" }}>{zh.admin.imageHint}</p>
        {imageUrl && (imageUrl.startsWith("/") || imageUrl.startsWith("https://") || imageUrl.startsWith("http://")) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" style={{ width: 160, maxWidth: "100%", marginTop: "0.75rem" }} />
        )}
      </div>
      <label className="row">
        <input type="checkbox" checked={usesAccountStock} onChange={(event) => {
          setUsesAccountStock(event.target.checked);
          if (event.target.checked) clearFieldError("stock");
        }} />
        {zh.admin.accountStock}
      </label>
      <fieldset className="card offer-editor">
        <legend>{zh.offer.title}</legend>
        <div className="filter-bar">
          <div>
            <label className="label" htmlFor={field("accessDays")}>{zh.admin.accessDays}</label>
            <input {...fieldAttributes("accessDays")} className="input" type="number" min={1} max={3660} value={accessDays} onChange={onFieldChange("accessDays", setAccessDays)} />
            {fieldMessage("accessDays")}
          </div>
          <div>
            <label className="label" htmlFor={field("deliveryMinutes")}>{zh.admin.deliveryMinutes}</label>
            <input {...fieldAttributes("deliveryMinutes")} className="input" type="number" min={1} max={129600} value={deliveryMinutes} onChange={onFieldChange("deliveryMinutes", setDeliveryMinutes)} />
            {fieldMessage("deliveryMinutes")}
          </div>
        </div>
        <div>
          <label className="label" htmlFor={field("supportTerms")}>{zh.admin.supportTerms}</label>
          <textarea {...fieldAttributes("supportTerms")} className="textarea" value={supportTerms} maxLength={1500} onChange={onFieldChange("supportTerms", setSupportTerms)} />
          {fieldMessage("supportTerms")}
        </div>
      </fieldset>
      <label className="row">
        <input type="checkbox" checked={isSubscription} onChange={(event) => setIsSubscription(event.target.checked)} />
        {zh.admin.subscription}
      </label>
      <label className="row">
        <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
        {zh.admin.visible}
      </label>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {message && <div className="alert alert-info" role="status">{message}</div>}
      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? zh.common.loading : zh.admin.save}
        </button>
        {product && (
          <button
            className="btn btn-danger"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              setFieldErrors({});
              setMessage("");
              try {
                const res = await fetch(`/api/admin/products/${product.id}`, { method: "DELETE" });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                  setError(typeof data.error === "string" && data.error ? data.error : zh.admin.actionFailed);
                  return;
                }
                setMessage(data.hidden ? zh.admin.hiddenBecauseOrdered : zh.admin.removed);
                router.refresh();
              } catch {
                setError(zh.common.requestFailed);
              } finally {
                setBusy(false);
              }
            }}
          >
            {zh.admin.remove}
          </button>
        )}
      </div>
    </form>
  );
}
