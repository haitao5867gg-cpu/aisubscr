"use client";
import { useState } from "react";
import { importRows, template } from "@/lib/store-files";
import { operationsPath, useStoreText } from "./StoreFields";
import { paymentAccountRequest } from "@/lib/payment-account-client";
import { useDict } from "./LocaleProvider";
export function StoreImport({ done }: { done: () => void }) {
  const l = useStoreText(),
    t = useDict();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof importRows>>>([]);
  const [errors, setErrors] = useState<string[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(file?: File) {
    setBusy(true);
    setError("");
    try {
      if (file) setRows([]);
      const values = file ? await importRows(file) : rows;
      const res = await paymentAccountRequest(operationsPath, t.admin.actionFailed, "POST", {
        op: "import",
        rows: values,
        preview: !!file,
      });
      if (file) {
        setErrors((await res.json()).errors);
        setRows(values);
      } else done();
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : l("请检查文件格式、列名与行数", "Check file format, headings and row count"),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <button className="btn btn-secondary" onClick={template}>
        {l("下载 CSV 模板", "Download CSV template")}
      </button>
      <p>
        {l(
          "支持 UTF-8 CSV 或 XLSX 首张工作表，最多 100 条、1 MB。按模板顺序使用文本列，不含公式。必填平台、邮箱、密码。日期格式 YYYY-MM-DD。",
          "UTF-8 CSV or XLSX sheet 1, up to 100 records and 1 MB. Keep template order, use text cells without formulas. Provider, email and password required. Dates YYYY-MM-DD.",
        )}
      </p>
      <small>
        provider · APPLE / GOOGLE
        <br />
        status · UNKNOWN / ACTIVE / ISSUE / DISABLED
        <br />
        twoFactor · UNKNOWN / ON / OFF
      </small>
      <input
        className="input"
        type="file"
        accept=".xlsx,.csv"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void submit(file);
        }}
      />
      {rows.map((row, i) => (
        <div key={i}>
          {i + 2} · {row.provider} · {row.email} · {row.balance} {row.currency}{" "}
          <strong>{errors[i] === "duplicate" ? t.admin.paymentAccounts.duplicate : errors[i] || "✓"}</strong>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      <button
        className="btn btn-primary"
        disabled={busy || !rows.length || errors.some(Boolean)}
        onClick={() => submit()}
      >
        {l("确认导入", "Confirm import")} ({rows.length})
      </button>
    </div>
  );
}
