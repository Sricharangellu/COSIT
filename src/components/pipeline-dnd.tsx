"use client";

import { useState, useTransition, type ReactNode } from "react";
import { setSubmissionStatus } from "@/app/app/actions";

const TYPE = "text/submission-id";

export function DragCard({ id, children }: { id: string; children: ReactNode }) {
  return (
    <li
      draggable
      onDragStart={(e) => e.dataTransfer.setData(TYPE, id)}
      className="cursor-grab rounded-md bg-white p-3 shadow-sm ring-1 ring-slate-200"
    >
      {children}
    </li>
  );
}

export function DropColumn({ status, label, children }: { status: string; label: string; children: ReactNode }) {
  const [over, setOver] = useState(false);
  const [pending, start] = useTransition();
  return (
    <section
      aria-label={label}
      aria-busy={pending}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData(TYPE);
        if (!id) return;
        const data = new FormData();
        data.set("id", id);
        data.set("status", status);
        start(() => setSubmissionStatus(data));
      }}
      className={`rounded-lg p-3 ${over ? "bg-indigo-100" : "bg-slate-100"}`}
    >
      {children}
    </section>
  );
}
