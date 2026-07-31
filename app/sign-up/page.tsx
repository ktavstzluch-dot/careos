"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccountType } from "@/lib/account";
import { supabase } from "@/lib/supabase";

function CareOSLogo() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex h-12 w-12 items-center justify-center rounded-[18px] border-[4px] border-[#2563EB] bg-white shadow-lg shadow-blue-100">
        <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#22C55E] text-white">♥</div>
      </div>
      <div>
        <div className="text-2xl font-black tracking-tight text-[#0F172A]">CareOS</div>
        <div className="text-xs font-medium text-[#64748B]">Trusted care for kids, pets and home</div>
      </div>
    </div>
  );
}

export default function SignUpPage() {
  const router = useRouter();
  const [accountType, setAccountType] = useState<AccountType>("client");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("role") === "caregiver") setAccountType("caregiver");
    const invitedEmail = query.get("email");
    if (invitedEmail) setEmail(invitedEmail);
  }, []);

  async function handleSignUp() {
    setMessage("");
    if (!fullName.trim() || !email.trim() || password.length < 6) {
      setMessage("Add your name, email and a password with at least 6 characters.");
      return;
    }

    setSaving(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: {
          account_type: accountType,
          full_name: fullName.trim(),
          phone: phone.trim(),
        },
      },
    });
    setSaving(false);

    if (error) {
      setMessage(error.message);
      return;
    }

    if (data.session && data.user) {
      router.push(accountType === "caregiver" ? "/caregiver" : "/dashboard");
      return;
    }

    setMessage(
      accountType === "caregiver"
        ? "Caregiver account created. Confirm your email to connect with inviting families."
        : "Client account created. Check your email for confirmation.",
    );
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-[#F8FAFC] via-blue-50 to-emerald-50 px-5 py-10 text-[#0F172A]">
      <div className="mx-auto w-full max-w-2xl rounded-[36px] border border-blue-100 bg-white p-7 shadow-2xl shadow-blue-100/60 md:p-10">
        <CareOSLogo />
        <h1 className="mt-8 text-4xl font-black tracking-tight">Create your CareOS account</h1>
        <p className="mt-2 text-[#64748B]">Choose how you will use CareOS.</p>

        <div className="mt-7 grid gap-3 sm:grid-cols-2">
          {([
            { id: "client" as const, title: "I need care", text: "Manage family, dependents and care sessions." },
            { id: "caregiver" as const, title: "I provide care", text: "View assigned sessions and share care updates." },
          ]).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setAccountType(option.id)}
              className={`rounded-[26px] border p-5 text-left transition ${
                accountType === option.id
                  ? "border-[#2563EB] bg-blue-50 shadow-lg shadow-blue-100"
                  : "border-blue-100 bg-white hover:bg-[#F8FAFC]"
              }`}
            >
              <span className="text-lg font-black">{option.title}</span>
              <span className="mt-2 block text-sm leading-6 text-[#64748B]">{option.text}</span>
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <input value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Full name" className="rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 text-sm font-medium outline-none focus:border-[#2563EB] focus:bg-white" />
          <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone (optional)" className="rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 text-sm font-medium outline-none focus:border-[#2563EB] focus:bg-white" />
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email" className="rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 text-sm font-medium outline-none focus:border-[#2563EB] focus:bg-white sm:col-span-2" />
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Password" className="rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 text-sm font-medium outline-none focus:border-[#2563EB] focus:bg-white sm:col-span-2" />
        </div>

        <button onClick={handleSignUp} disabled={saving} className="mt-6 w-full rounded-2xl bg-[#2563EB] p-4 text-sm font-bold text-white shadow-lg shadow-blue-200 transition hover:bg-[#1D4ED8] disabled:bg-slate-300">
          {saving ? "Creating account..." : accountType === "caregiver" ? "Create caregiver account" : "Create client account"}
        </button>
        <button type="button" onClick={() => router.push("/sign-in")} className="mt-3 w-full rounded-2xl p-3 text-sm font-bold text-[#2563EB]">Already have an account? Sign in</button>
        {message && <p className="mt-4 rounded-2xl bg-blue-50 p-4 text-sm font-medium text-[#64748B]">{message}</p>}
      </div>
    </main>
  );
}
