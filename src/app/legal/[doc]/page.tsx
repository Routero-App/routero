import React from "react";
import Link from "next/link";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DeleteAccountForm } from "../../../components/DeleteAccountForm";
import {
  interpolateLegalTemplate,
  LEGAL_CONFIG,
  LEGAL_DOCUMENTS,
} from "../../../services/supabase/legalService";

const FILE_BY_SLUG: Record<string, string> = {
  terms: "terminos.md",
  privacy: "privacidad.md",
  cookies: "cookies.md",
  refunds: "reembolsos.md",
};

export default async function LegalDocumentPage({
  params,
}: {
  params: Promise<{ doc: string }>;
}) {
  const { doc } = await params;

  if (doc === "delete-account") {
    return <DeleteAccountForm />;
  }

  const filename = FILE_BY_SLUG[doc] || "terminos.md";
  const meta = LEGAL_DOCUMENTS.find((d) => d.slug === doc) || LEGAL_DOCUMENTS[0];
  let content = "";

  try {
    const raw = await readFile(
      path.join(process.cwd(), "src", "content", "legal", filename),
      "utf8"
    );
    content = interpolateLegalTemplate(raw);
  } catch {
    content = "Legal document not found.";
  }

  return (
    <div style={{ maxWidth: "820px", margin: "0 auto" }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">{meta.titleEn}</h1>
          <p className="page-subtitle">
            Version {LEGAL_CONFIG.version} · Effective {LEGAL_CONFIG.fechaVigencia}
          </p>
        </div>
        <div className="btn-group">
          {LEGAL_DOCUMENTS.map((d) => (
            <Link
              key={d.slug}
              href={`/legal/${d.slug}`}
              className={`btn btn-sm ${d.slug === meta.slug ? "btn-primary" : ""}`}
            >
              {d.titleEn}
            </Link>
          ))}
        </div>
      </div>

      <article className="card">
        <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.65, fontSize: "0.94rem" }}>
          {content}
        </div>
      </article>
    </div>
  );
}
