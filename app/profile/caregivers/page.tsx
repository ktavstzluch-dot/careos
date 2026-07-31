"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  caregiverRoleOptions,
  caregiverSelect,
  type Caregiver,
} from "@/lib/caregivers";
import { getProfileFromUser } from "@/lib/profile";
import { supabase } from "@/lib/supabase";

type Family = {
  id: string;
  name: string;
};

type CaregiverForm = {
  fullName: string;
  role: string;
  phone: string;
  email: string;
  notes: string;
};

type CaregiverRatingSummary = {
  average: number;
  count: number;
};

const emptyForm: CaregiverForm = {
  fullName: "",
  role: "Caregiver",
  phone: "",
  email: "",
  notes: "",
};

const CAREGIVER_PHOTO_BUCKET = "caregiver-photos";
const CAREGIVER_PHOTO_MAX_SIZE = 5 * 1024 * 1024;
const CAREGIVER_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

const navItems = [
  { label: "Home", icon: "\u2302", href: "/dashboard" },
  { label: "Schedule", icon: "\u25A3", href: "/schedule" },
  { label: "Care Log", icon: "\u25A1", href: "/care-log" },
  { label: "Messages", icon: "\u25CD", href: "/messages" },
  { label: "Profile", icon: "\u2659", href: "/profile" },
];

function CareOSLogo() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex h-12 w-12 items-center justify-center rounded-[18px] border-[4px] border-[#2563EB] bg-white shadow-lg shadow-blue-100">
        <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#22C55E] text-white">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
            <path d="M12 20.2 5.9 14.7C2.5 11.6 2.3 7.1 5.4 4.8 7.2 3.5 9.8 3.8 12 6c2.2-2.2 4.8-2.5 6.6-1.2 3.1 2.3 2.9 6.8-.5 9.9L12 20.2Z" />
          </svg>
        </div>
      </div>
      <div>
        <div className="text-2xl font-black tracking-tight text-[#0F172A]">CareOS</div>
        <div className="hidden text-xs font-medium text-[#64748B] sm:block">
          Trusted care for kids, pets and home
        </div>
      </div>
    </div>
  );
}

function CaregiverIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-7 w-7"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />
      <path d="M4.5 20c1.4-3.4 3.9-5.2 7.5-5.2s6.1 1.8 7.5 5.2" />
      <path d="m17.2 12.8 1.3 1.3 2.5-2.7" />
    </svg>
  );
}

export default function CaregiversPage() {
  const router = useRouter();
  const [family, setFamily] = useState<Family | null>(null);
  const [caregivers, setCaregivers] = useState<Caregiver[]>([]);
  const [userId, setUserId] = useState("");
  const [displayName, setDisplayName] = useState("CareOS Family");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<CaregiverForm>(emptyForm);
  const [caregiverPhotoUrls, setCaregiverPhotoUrls] = useState<Record<string, string>>({});
  const [caregiverRatings, setCaregiverRatings] = useState<Record<string, CaregiverRatingSummary>>({});
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoInputKey, setPhotoInputKey] = useState(0);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | null>(null);

  async function loadCaregivers() {
    setLoading(true);

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      router.push("/sign-in");
      return;
    }

    const profile = getProfileFromUser(userData.user);
    setUserId(userData.user.id);
    setDisplayName(profile.displayName);
    setAvatarUrl(profile.avatarUrl);

    const { data: familyData } = await supabase
      .from("families")
      .select("id, name")
      .eq("owner_id", userData.user.id)
      .maybeSingle();

    if (!familyData) {
      router.push("/dashboard");
      return;
    }

    setFamily(familyData as Family);

    const { data, error } = await supabase
      .from("caregivers")
      .select(caregiverSelect)
      .eq("family_id", familyData.id)
      .order("status", { ascending: true })
      .order("full_name", { ascending: true });

    if (error) {
      setMessage(error.message);
      setMessageType("error");
    }

    const loadedCaregivers = (data || []) as Caregiver[];
    setCaregivers(loadedCaregivers);

    const { data: ratingData, error: ratingError } = loadedCaregivers.length > 0
      ? await supabase
          .from("caregiver_ratings")
          .select("caregiver_id, rating")
          .in("caregiver_id", loadedCaregivers.map((caregiver) => caregiver.id))
      : { data: [], error: null };

    if (ratingError) {
      setMessage(ratingError.message);
      setMessageType("error");
    }

    const ratingTotals = (ratingData || []).reduce<
      Record<string, { total: number; count: number }>
    >((totals, item) => {
      const current = totals[item.caregiver_id] || { total: 0, count: 0 };
      totals[item.caregiver_id] = {
        total: current.total + item.rating,
        count: current.count + 1,
      };
      return totals;
    }, {});

    setCaregiverRatings(
      Object.fromEntries(
        Object.entries(ratingTotals).map(([caregiverId, total]) => [
          caregiverId,
          {
            average: total.total / total.count,
            count: total.count,
          },
        ]),
      ),
    );

    const marketplaceUserIds = loadedCaregivers
      .map((caregiver) => caregiver.auth_user_id)
      .filter((id): id is string => Boolean(id));
    const { data: marketplacePhotoData } = marketplaceUserIds.length > 0
      ? await supabase
          .from("caregiver_marketplace_profiles")
          .select("user_id, photo_url, photo_path")
          .in("user_id", marketplaceUserIds)
      : { data: [] };
    const marketplacePhotos = new Map(
      (marketplacePhotoData || []).map((item) => [item.user_id, item]),
    );

    const photoEntries = await Promise.all(
      loadedCaregivers.map(async (caregiver) => {
        const marketplacePhoto = caregiver.auth_user_id
          ? marketplacePhotos.get(caregiver.auth_user_id)
          : null;
        const storedPhotoPath = caregiver.photo_path || marketplacePhoto?.photo_path;

        if (!storedPhotoPath) {
          return marketplacePhoto
            ? ([caregiver.id, marketplacePhoto.photo_url || ""] as const)
            : null;
        }

        const { data: signedPhoto } = await supabase.storage
          .from(CAREGIVER_PHOTO_BUCKET)
          .createSignedUrl(storedPhotoPath, 60 * 60);

        return signedPhoto?.signedUrl
          ? ([caregiver.id, signedPhoto.signedUrl] as const)
          : null;
      }),
    );

    setCaregiverPhotoUrls(
      Object.fromEntries(
        photoEntries.filter(
          (entry): entry is readonly [string, string] => Boolean(entry),
        ),
      ),
    );
    setLoading(false);
  }

  useEffect(() => {
    loadCaregivers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!photoFile) return;

    const nextPreview = URL.createObjectURL(photoFile);
    setPhotoPreview(nextPreview);

    return () => URL.revokeObjectURL(nextPreview);
  }, [photoFile]);

  const initials = displayName.slice(0, 1).toUpperCase();
  const activeCaregivers = useMemo(
    () => caregivers.filter((caregiver) => caregiver.status === "active"),
    [caregivers],
  );
  const inactiveCaregivers = useMemo(
    () => caregivers.filter((caregiver) => caregiver.status === "inactive"),
    [caregivers],
  );
  const editingCaregiver = useMemo(
    () => caregivers.find((caregiver) => caregiver.id === editingId) || null,
    [caregivers, editingId],
  );
  const formPhotoSrc =
    photoPreview ||
    (!removePhoto && editingId ? caregiverPhotoUrls[editingId] || "" : "");

  function updateForm(field: keyof CaregiverForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function startAdding() {
    setEditingId(null);
    setForm(emptyForm);
    setPhotoFile(null);
    setPhotoPreview("");
    setRemovePhoto(false);
    setPhotoInputKey((current) => current + 1);
    setMessage("");
    setMessageType(null);
    setShowForm(true);
  }

  function startEditing(caregiver: Caregiver) {
    setEditingId(caregiver.id);
    setForm({
      fullName: caregiver.full_name,
      role: caregiver.role,
      phone: caregiver.phone || "",
      email: caregiver.email || "",
      notes: caregiver.notes || "",
    });
    setPhotoFile(null);
    setPhotoPreview("");
    setRemovePhoto(false);
    setPhotoInputKey((current) => current + 1);
    setMessage("");
    setMessageType(null);
    setShowForm(true);
  }

  function cancelEditing() {
    setEditingId(null);
    setForm(emptyForm);
    setPhotoFile(null);
    setPhotoPreview("");
    setRemovePhoto(false);
    setPhotoInputKey((current) => current + 1);
    setShowForm(false);
    setMessage("");
    setMessageType(null);
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!CAREGIVER_PHOTO_TYPES.includes(file.type)) {
      setMessage("Please choose a JPG, PNG or WebP image.");
      setMessageType("error");
      event.target.value = "";
      return;
    }

    if (file.size > CAREGIVER_PHOTO_MAX_SIZE) {
      setMessage("The caregiver photo must be 5 MB or smaller.");
      setMessageType("error");
      event.target.value = "";
      return;
    }

    setPhotoFile(file);
    setRemovePhoto(false);
    setMessage("");
    setMessageType(null);
  }

  function markPhotoForRemoval() {
    setPhotoFile(null);
    setPhotoPreview("");
    setRemovePhoto(true);
    setPhotoInputKey((current) => current + 1);
    setMessage("");
    setMessageType(null);
  }

  async function saveCaregiver(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const fullName = form.fullName.trim();
    const role = form.role.trim();
    const phone = form.phone.trim();
    const email = form.email.trim();
    const notes = form.notes.trim();

    if (!family || !userId || !fullName || !role) {
      setMessage("Please add the caregiver name and role.");
      setMessageType("error");
      return;
    }

    setSaving(true);
    setMessage("");
    setMessageType(null);

    const caregiverId = editingId || crypto.randomUUID();
    const previousPhotoPath = editingCaregiver?.photo_path || null;
    let nextPhotoPath = removePhoto ? null : previousPhotoPath;
    let uploadedPhotoPath: string | null = null;

    try {
      if (photoFile) {
        const safeName = photoFile.name.replace(/[^a-zA-Z0-9._-]/g, "-");
        uploadedPhotoPath = `${userId}/${caregiverId}/${Date.now()}-${safeName}`;

        const { error: uploadError } = await supabase.storage
          .from(CAREGIVER_PHOTO_BUCKET)
          .upload(uploadedPhotoPath, photoFile, {
            cacheControl: "3600",
            upsert: false,
          });

        if (uploadError) throw uploadError;
        nextPhotoPath = uploadedPhotoPath;
      }

      const payload = {
        full_name: fullName,
        role,
        phone: phone || null,
        email: email || null,
        notes: notes || null,
        photo_path: nextPhotoPath,
        updated_at: new Date().toISOString(),
      };

      const query = editingId
        ? supabase
            .from("caregivers")
            .update(payload)
            .eq("id", editingId)
            .eq("family_id", family.id)
        : supabase.from("caregivers").insert({
            id: caregiverId,
            ...payload,
            family_id: family.id,
            created_by: userId,
            status: "active",
          });

      const { data, error } = await query.select(caregiverSelect).single();
      if (error || !data) {
        throw error || new Error("Caregiver could not be saved.");
      }

      const savedCaregiver = data as Caregiver;
      let savedPhotoUrl = "";

      if (savedCaregiver.photo_path) {
        const { data: signedPhoto } = await supabase.storage
          .from(CAREGIVER_PHOTO_BUCKET)
          .createSignedUrl(savedCaregiver.photo_path, 60 * 60);
        savedPhotoUrl = signedPhoto?.signedUrl || "";
      }

      if (previousPhotoPath && previousPhotoPath !== savedCaregiver.photo_path) {
        await supabase.storage.from(CAREGIVER_PHOTO_BUCKET).remove([previousPhotoPath]);
      }

      setCaregivers((current) => {
        const withoutSaved = current.filter(
          (caregiver) => caregiver.id !== savedCaregiver.id,
        );
        return [...withoutSaved, savedCaregiver].sort((first, second) =>
          first.full_name.localeCompare(second.full_name),
        );
      });
      setCaregiverPhotoUrls((current) => {
        const next = { ...current };
        if (savedPhotoUrl) {
          next[savedCaregiver.id] = savedPhotoUrl;
        } else {
          delete next[savedCaregiver.id];
        }
        return next;
      });
      setEditingId(null);
      setForm(emptyForm);
      setPhotoFile(null);
      setPhotoPreview("");
      setRemovePhoto(false);
      setPhotoInputKey((current) => current + 1);
      setShowForm(false);
      setMessage(editingId ? "Caregiver updated." : "Caregiver added.");
      setMessageType("success");
    } catch (error) {
      if (uploadedPhotoPath) {
        await supabase.storage.from(CAREGIVER_PHOTO_BUCKET).remove([uploadedPhotoPath]);
      }
      setMessage(error instanceof Error ? error.message : "Caregiver could not be saved.");
      setMessageType("error");
    } finally {
      setSaving(false);
    }
  }

  async function toggleCaregiverStatus(caregiver: Caregiver) {
    if (!family) return;

    const nextStatus = caregiver.status === "active" ? "inactive" : "active";
    setMessage("");
    setMessageType(null);

    const { data, error } = await supabase
      .from("caregivers")
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", caregiver.id)
      .eq("family_id", family.id)
      .select(caregiverSelect)
      .single();

    if (error || !data) {
      setMessage(error?.message || "Caregiver status could not be changed.");
      setMessageType("error");
      return;
    }

    const updatedCaregiver = data as Caregiver;
    setCaregivers((current) =>
      current.map((item) => (item.id === updatedCaregiver.id ? updatedCaregiver : item)),
    );
    setMessage(nextStatus === "active" ? "Caregiver restored." : "Caregiver archived.");
    setMessageType("success");
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/sign-in");
  }

  function renderCaregiverCard(caregiver: Caregiver) {
    const caregiverInitial = caregiver.full_name.slice(0, 1).toUpperCase();
    const isActive = caregiver.status === "active";
    const caregiverPhotoUrl = Object.prototype.hasOwnProperty.call(caregiverPhotoUrls, caregiver.id)
      ? caregiverPhotoUrls[caregiver.id]
      : caregiver.marketplace_photo_url;
    const ratingSummary = caregiverRatings[caregiver.id];

    return (
      <article
        key={caregiver.id}
        className={`rounded-[30px] border p-5 transition ${
          isActive
            ? "border-blue-100 bg-white shadow-sm hover:-translate-y-0.5 hover:shadow-xl hover:shadow-blue-100/50"
            : "border-slate-200 bg-slate-50 opacity-80"
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          {caregiverPhotoUrl ? (
            <img
              src={caregiverPhotoUrl}
              alt={caregiver.full_name}
              className="h-16 w-16 rounded-[22px] object-cover shadow-lg shadow-blue-100 ring-2 ring-white"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-gradient-to-br from-[#2563EB] to-[#22C55E] text-2xl font-black text-white shadow-lg shadow-blue-100">
              {caregiverInitial}
            </div>
          )}
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-bold ${
              isActive
                ? "bg-emerald-50 text-[#16A34A]"
                : "bg-white text-[#64748B] ring-1 ring-slate-200"
            }`}
          >
            {isActive ? "Active" : "Archived"}
          </span>
        </div>

        <h3 className="mt-5 text-xl font-black text-[#0F172A]">{caregiver.full_name}</h3>
        <p className="mt-1 text-sm font-semibold text-[#2563EB]">{caregiver.role}</p>
        <span
          className={`mt-3 inline-flex rounded-full px-3 py-1 text-[11px] font-bold ${
            caregiver.auth_user_id
              ? "bg-emerald-50 text-[#16A34A]"
              : "bg-amber-50 text-amber-700"
          }`}
        >
          {caregiver.auth_user_id ? "Marketplace caregiver" : "Private contact"}
        </span>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-0.5"
            aria-label={
              ratingSummary
                ? `${ratingSummary.average.toFixed(1)} out of 5 from ${ratingSummary.count} ratings`
                : "No ratings yet"
            }
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <span
                key={star}
                aria-hidden="true"
                className={`text-lg leading-none ${
                  ratingSummary && star <= Math.round(ratingSummary.average)
                    ? "text-[#2563EB]"
                    : "text-blue-100"
                }`}
              >
                ★
              </span>
            ))}
          </div>
          <span className="text-xs font-semibold text-[#64748B]">
            {ratingSummary
              ? `${ratingSummary.average.toFixed(1)} (${ratingSummary.count})`
              : "No ratings yet"}
          </span>
        </div>

        <div className="mt-5 space-y-2 text-sm text-[#64748B]">
          <p className="break-words">{caregiver.phone || "Phone not added"}</p>
          <p className="break-words">{caregiver.email || "Email not added"}</p>
          {caregiver.notes && (
            <p className="line-clamp-3 rounded-2xl bg-[#F8FAFC] p-3 leading-6">
              {caregiver.notes}
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => startEditing(caregiver)}
            className="rounded-full bg-blue-50 px-4 py-2 text-xs font-bold text-[#2563EB] transition hover:bg-blue-100"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => toggleCaregiverStatus(caregiver)}
            className="rounded-full bg-white px-4 py-2 text-xs font-bold text-[#64748B] ring-1 ring-blue-100 transition hover:bg-[#F8FAFC]"
          >
            {isActive ? "Archive" : "Restore"}
          </button>
        </div>
      </article>
    );
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC]">
        <div className="rounded-[28px] border border-blue-100 bg-white px-8 py-6 shadow-sm">
          <p className="text-sm font-medium text-[#64748B]">Loading caregivers...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F8FAFC] pb-28 text-[#0F172A]">
      <header className="sticky top-0 z-30 border-b border-blue-100/70 bg-white/95 px-5 py-4 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <button onClick={() => router.push("/dashboard")} className="text-left">
            <CareOSLogo />
          </button>

          <div className="hidden items-center gap-2 rounded-full bg-[#F8FAFC] p-1 md:flex">
            {navItems.map((item) => (
              <button
                key={item.label}
                onClick={() => router.push(item.href)}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                  item.label === "Profile"
                    ? "bg-[#2563EB] text-white shadow-sm shadow-blue-200"
                    : "text-[#64748B] hover:bg-white hover:text-[#2563EB]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <button
              onClick={() => setAccountMenuOpen((open) => !open)}
              className="flex items-center gap-3 rounded-[22px] bg-white px-3 py-2 pr-4 shadow-sm ring-1 ring-blue-100"
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="h-10 w-10 rounded-2xl object-cover" />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#22C55E] text-sm font-bold text-white">
                  {initials}
                </div>
              )}
              <p className="hidden max-w-[180px] truncate text-sm font-semibold text-[#0F172A] sm:block">
                {displayName}
              </p>
            </button>

            {accountMenuOpen && (
              <div className="absolute right-0 mt-3 w-64 rounded-[24px] bg-white p-2 shadow-2xl shadow-blue-100/70 ring-1 ring-blue-100">
                <button
                  onClick={handleLogout}
                  className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-medium text-[#EF4444] transition hover:bg-red-50"
                >
                  Sign Out
                  <span>↗</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-5 py-7 md:py-9">
        <button
          type="button"
          onClick={() => router.push("/profile")}
          className="mb-5 flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-[#0F172A] shadow-sm ring-1 ring-blue-100 transition hover:bg-blue-50 hover:text-[#2563EB]"
        >
          ←
        </button>

        <section className="rounded-[36px] border border-blue-100 bg-gradient-to-br from-white via-blue-50 to-emerald-50 p-6 shadow-xl shadow-blue-100/45 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[24px] bg-white text-[#2563EB] shadow-sm ring-1 ring-blue-100">
                <CaregiverIcon />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#64748B]">Trusted care team</p>
                <h1 className="mt-1 text-3xl font-black tracking-tight text-[#0F172A]">
                  Caregivers
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-[#64748B]">
                  Add the people your family trusts, then select them when planning care sessions.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => router.push("/profile/caregivers/search")}
                className="rounded-full bg-[#2563EB] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-blue-200 transition hover:bg-[#1D4ED8]"
              >
                Find a caregiver
              </button>
              <button
                type="button"
                onClick={startAdding}
                className="rounded-full bg-white px-6 py-3 text-sm font-bold text-[#64748B] ring-1 ring-blue-100 transition hover:bg-blue-50 hover:text-[#2563EB]"
              >
                Add private contact
              </button>
            </div>
          </div>

          <div className="mt-7 grid grid-cols-2 gap-3 sm:max-w-sm">
            <div className="rounded-[22px] bg-white/90 p-4">
              <p className="text-3xl font-black text-[#2563EB]">{activeCaregivers.length}</p>
              <p className="mt-1 text-xs font-semibold text-[#64748B]">Active</p>
            </div>
            <div className="rounded-[22px] bg-white/90 p-4">
              <p className="text-3xl font-black text-[#64748B]">{caregivers.length}</p>
              <p className="mt-1 text-xs font-semibold text-[#64748B]">Total</p>
            </div>
          </div>
        </section>

        {showForm && (
          <form
            onSubmit={saveCaregiver}
            className="mt-6 overflow-hidden rounded-[32px] border border-blue-100 bg-white shadow-xl shadow-blue-100/40"
          >
            <div className="flex items-start justify-between gap-4 border-b border-blue-100 bg-[#F8FAFC] px-5 py-5 sm:px-7">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.14em] text-[#2563EB]">
                  Caregiver profile
                </p>
                <h2 className="mt-1 text-2xl font-black text-[#0F172A]">
                  {editingId ? "Edit caregiver" : "Add caregiver"}
                </h2>
              </div>
              <button
                type="button"
                onClick={cancelEditing}
                disabled={saving}
                aria-label="Close caregiver form"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-lg font-bold text-[#64748B] ring-1 ring-blue-100 transition hover:bg-blue-50"
              >
                ×
              </button>
            </div>

            <div className="p-5 sm:p-7">
              <div className="grid gap-5 md:grid-cols-2">
                <div className="rounded-[26px] border border-blue-100 bg-[#F8FAFC] p-5 md:col-span-2">
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                    {formPhotoSrc ? (
                      <img
                        src={formPhotoSrc}
                        alt="Caregiver photo preview"
                        className="h-28 w-28 shrink-0 rounded-[30px] object-cover shadow-lg shadow-blue-100 ring-4 ring-white"
                      />
                    ) : (
                      <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-[30px] bg-gradient-to-br from-[#2563EB] to-[#22C55E] text-4xl font-black text-white shadow-lg shadow-blue-100 ring-4 ring-white">
                        {form.fullName.trim().slice(0, 1).toUpperCase() || <CaregiverIcon />}
                      </div>
                    )}

                    <div>
                      <p className="text-sm font-black text-[#0F172A]">Profile photo</p>
                      <p
                        id="caregiver-photo-help"
                        className="mt-1 text-xs leading-5 text-[#64748B]"
                      >
                        JPG, PNG or WebP. Maximum file size 5 MB.
                      </p>
                      {removePhoto && editingCaregiver?.photo_path && (
                        <p className="mt-2 text-xs font-bold text-[#EF4444]">
                          The current photo will be removed when you save.
                        </p>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        <label
                          htmlFor="caregiver-photo"
                          className="cursor-pointer rounded-full bg-[#2563EB] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1D4ED8]"
                        >
                          {formPhotoSrc ? "Replace photo" : "Choose photo"}
                        </label>
                        <input
                          key={photoInputKey}
                          id="caregiver-photo"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handlePhotoChange}
                          aria-describedby="caregiver-photo-help"
                          disabled={saving}
                          className="sr-only"
                        />
                        {(formPhotoSrc ||
                          (!removePhoto && Boolean(editingCaregiver?.photo_path))) && (
                          <button
                            type="button"
                            onClick={markPhotoForRemoval}
                            disabled={saving}
                            className="rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#EF4444] ring-1 ring-red-100 transition hover:bg-red-50"
                          >
                            Remove photo
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <label className="text-sm font-bold text-[#0F172A]">
                  Full name
                  <input
                    value={form.fullName}
                    onChange={(event) => updateForm("fullName", event.target.value)}
                    placeholder="Anna Johnson"
                    maxLength={160}
                    required
                    className="mt-2 w-full rounded-[20px] border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm font-medium outline-none transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-blue-50"
                  />
                </label>

                <label className="text-sm font-bold text-[#0F172A]">
                  Role
                  <select
                    value={form.role}
                    onChange={(event) => updateForm("role", event.target.value)}
                    required
                    className="mt-2 w-full rounded-[20px] border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm font-medium outline-none transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-blue-50"
                  >
                    {caregiverRoleOptions.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm font-bold text-[#0F172A]">
                  Phone
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(event) => updateForm("phone", event.target.value)}
                    placeholder="+1 555 123 4567"
                    className="mt-2 w-full rounded-[20px] border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm font-medium outline-none transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-blue-50"
                  />
                </label>

                <label className="text-sm font-bold text-[#0F172A]">
                  Email
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => updateForm("email", event.target.value)}
                    placeholder="anna@example.com"
                    className="mt-2 w-full rounded-[20px] border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm font-medium outline-none transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-blue-50"
                  />
                </label>

                <label className="text-sm font-bold text-[#0F172A] md:col-span-2">
                  Notes
                  <textarea
                    value={form.notes}
                    onChange={(event) => updateForm("notes", event.target.value)}
                    placeholder="Experience, availability, preferences or anything the family should remember..."
                    className="mt-2 min-h-28 w-full resize-y rounded-[20px] border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm font-medium leading-6 outline-none transition focus:border-[#2563EB] focus:bg-white focus:ring-4 focus:ring-blue-50"
                  />
                </label>
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 border-t border-blue-100 pt-5 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={cancelEditing}
                  disabled={saving}
                  className="rounded-full bg-white px-6 py-3 text-sm font-bold text-[#64748B] ring-1 ring-blue-100 transition hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-full bg-[#2563EB] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-blue-200 transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? "Saving..." : editingId ? "Save changes" : "Add caregiver"}
                </button>
              </div>
            </div>
          </form>
        )}

        {message && (
          <p
            aria-live="polite"
            className={`mt-5 rounded-[22px] px-5 py-3 text-sm font-bold ${
              messageType === "error"
                ? "bg-red-50 text-[#EF4444]"
                : "bg-emerald-50 text-[#16A34A]"
            }`}
          >
            {message}
          </p>
        )}

        <section className="mt-6 rounded-[36px] border border-blue-100 bg-white p-6 shadow-xl shadow-blue-100/45 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[#64748B]">{family?.name || "Family"}</p>
              <h2 className="mt-1 text-2xl font-black text-[#0F172A]">Your care team</h2>
            </div>
            <span className="rounded-full bg-blue-50 px-4 py-2 text-xs font-bold text-[#2563EB]">
              {activeCaregivers.length} available
            </span>
          </div>

          {activeCaregivers.length === 0 ? (
            <div className="mt-6 rounded-[28px] border border-dashed border-blue-200 bg-blue-50/40 p-10 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[24px] bg-white text-[#2563EB] shadow-sm">
                <CaregiverIcon />
              </div>
              <p className="mt-4 text-lg font-black text-[#0F172A]">No caregivers yet</p>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#64748B]">
                Browse verified profiles, compare ratings and prices, then add someone to your care team.
              </p>
              <button
                type="button"
                onClick={() => router.push("/profile/caregivers/search")}
                className="mt-5 rounded-full bg-[#2563EB] px-5 py-3 text-sm font-bold text-white"
              >
                Browse caregivers
              </button>
            </div>
          ) : (
            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {activeCaregivers.map(renderCaregiverCard)}
            </div>
          )}

          {inactiveCaregivers.length > 0 && (
            <div className="mt-8 border-t border-blue-100 pt-7">
              <h3 className="text-lg font-black text-[#0F172A]">Archived caregivers</h3>
              <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {inactiveCaregivers.map(renderCaregiverCard)}
              </div>
            </div>
          )}
        </section>
      </section>

      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-blue-100 bg-white/95 px-4 py-3 backdrop-blur-xl md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {navItems.map((item) => (
            <button
              key={item.label}
              onClick={() => router.push(item.href)}
              className={`rounded-2xl px-2 py-2 text-center text-[11px] font-semibold ${
                item.label === "Profile" ? "bg-blue-50 text-[#2563EB]" : "text-[#64748B]"
              }`}
            >
              <div className="text-lg leading-5">{item.icon}</div>
              <div className="mt-1">{item.label}</div>
            </button>
          ))}
        </div>
      </nav>
    </main>
  );
}
