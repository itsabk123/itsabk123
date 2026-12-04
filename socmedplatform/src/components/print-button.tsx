"use client";
export function PrintButton({ label = "Save as PDF / Print" }: { label?: string }) {
  return <button type="button" className="btn-secondary btn-sm" onClick={() => window.print()}>{label}</button>;
}
