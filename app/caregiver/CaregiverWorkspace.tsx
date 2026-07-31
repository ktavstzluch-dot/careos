"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AccountProfile } from "@/lib/account";
import { ensureAccountProfile } from "@/lib/account";
import { supabase } from "@/lib/supabase";

export type CaregiverSection = "today" | "schedule" | "care-log" | "messages" | "profile";

type CaregiverLink = {
  id: string;
  family_id: string;
  full_name: string;
  role: string;
  photo_path: string | null;
  status: "active" | "inactive";
  families: { name: string } | { name: string }[] | null;
};

type CareSession = {
  id: string;
  family_id: string;
  dependent_id: string;
  caregiver_id: string | null;
  title: string | null;
  care_type: string | null;
  caregiver_name: string | null;
  status: "pending" | "scheduled" | "active" | "completed" | "cancelled";
  starts_at: string | null;
  ends_at: string | null;
  actual_started_at: string | null;
  actual_ended_at: string | null;
  notes: string | null;
  instructions: string | null;
  planned_actions: Array<{
    id: string;
    type: string;
    label: string;
    notes?: string;
  }>;
};

type Dependent = {
  id: string;
  name: string;
  type: "child" | "pet" | "elder";
  photo_url: string | null;
};

type CareChat = {
  id: string;
  family_id: string;
  care_session_id: string | null;
  title: string;
  caregiver_role: string | null;
};

type CareMessage = {
  id: string;
  chat_id: string;
  sender_name: string | null;
  sender_role: string;
  body: string;
  created_at: string;
};

type MarketplaceForm = {
  headline: string;
  bio: string;
  primaryRole: string;
  services: string[];
  hourlyRate: string;
  yearsExperience: string;
  city: string;
  state: string;
  availability: string;
  photoUrl: string;
  acceptingClients: boolean;
  published: boolean;
};

const marketplaceServiceOptions = [
  "Child care",
  "Pet care",
  "Elder care",
  "Home care",
  "Transportation",
  "Meal preparation",
  "Medication reminders",
  "Overnight care",
] as const;

const emptyMarketplaceForm: MarketplaceForm = {
  headline: "",
  bio: "",
  primaryRole: "Caregiver",
  services: [],
  hourlyRate: "",
  yearsExperience: "0",
  city: "",
  state: "",
  availability: "",
  photoUrl: "",
  acceptingClients: true,
  published: false,
};

const CAREGIVER_MARKETPLACE_PHOTO_BUCKET = "caregiver-photos";
const CAREGIVER_PHOTO_MAX_SIZE = 5 * 1024 * 1024;
const CAREGIVER_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

const navigation: Array<{ id: CaregiverSection; label: string; href: string }> = [
  { id: "today", label: "Today", href: "/caregiver" },
  { id: "schedule", label: "Schedule", href: "/caregiver/schedule" },
  { id: "care-log", label: "Care Log", href: "/caregiver/care-log" },
  { id: "messages", label: "Messages", href: "/caregiver/messages" },
  { id: "profile", label: "Profile", href: "/caregiver/profile" },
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
        <div className="text-xs font-medium text-[#64748B]">Caregiver workspace</div>
      </div>
    </div>
  );
}

function formatSessionDate(value: string | null) {
  if (!value) return "Time to be confirmed";
  return new Intl.DateTimeFormat("en", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function formatSessionTime(value: string | null) {
  if (!value) return "To be confirmed";
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDuration(startValue: string | null, endValue: string | null) {
  if (!startValue || !endValue) return "To be confirmed";
  const minutes = Math.max(0, Math.round((new Date(endValue).getTime() - new Date(startValue).getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  if (!hours) return `${remainingMinutes}m`;
  if (!remainingMinutes) return `${hours}h`;
  return `${hours}h ${remainingMinutes}m`;
}

function getFamilyName(link: CaregiverLink | undefined) {
  if (!link?.families) return "CareOS Family";
  return Array.isArray(link.families) ? link.families[0]?.name || "CareOS Family" : link.families.name;
}

export default function CaregiverWorkspace({ activeSection }: { activeSection: CaregiverSection }) {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [links, setLinks] = useState<CaregiverLink[]>([]);
  const [sessions, setSessions] = useState<CareSession[]>([]);
  const [dependents, setDependents] = useState<Dependent[]>([]);
  const [ratingAverage, setRatingAverage] = useState<number | null>(null);
  const [ratingCount, setRatingCount] = useState(0);
  const [caregiverPhotoUrl, setCaregiverPhotoUrl] = useState("");
  const [chats, setChats] = useState<CareChat[]>([]);
  const [messages, setMessages] = useState<CareMessage[]>([]);
  const [activeChatId, setActiveChatId] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [marketplaceForm, setMarketplaceForm] = useState<MarketplaceForm>(emptyMarketplaceForm);
  const [photoPath, setPhotoPath] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoInputKey, setPhotoInputKey] = useState(0);
  const [respondingSessionId, setRespondingSessionId] = useState("");
  const [selectedRequestId, setSelectedRequestId] = useState("");

  async function loadWorkspace() {
    setLoading(true);
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) {
      router.push("/sign-in");
      return;
    }

    setUserId(authData.user.id);
    const accountProfile = await ensureAccountProfile(authData.user);
    if (!accountProfile || accountProfile.account_type !== "caregiver") {
      router.push("/dashboard");
      return;
    }

    await supabase.rpc("claim_caregiver_account");
    setProfile(accountProfile);
    setProfileName(accountProfile.display_name);
    setProfilePhone(accountProfile.phone || "");

    const { data: marketplaceData } = await supabase
      .from("caregiver_marketplace_profiles")
      .select("headline, bio, primary_role, services, hourly_rate, years_experience, city, state, availability_text, photo_url, photo_path, accepting_clients, published")
      .eq("user_id", authData.user.id)
      .maybeSingle();

    setMarketplaceForm(
      marketplaceData
        ? {
            headline: marketplaceData.headline || "",
            bio: marketplaceData.bio || "",
            primaryRole: marketplaceData.primary_role || "Caregiver",
            services: Array.isArray(marketplaceData.services) ? marketplaceData.services : [],
            hourlyRate: marketplaceData.hourly_rate === null ? "" : String(marketplaceData.hourly_rate),
            yearsExperience: String(marketplaceData.years_experience || 0),
            city: marketplaceData.city || "",
            state: marketplaceData.state || "",
            availability: marketplaceData.availability_text || "",
            photoUrl: marketplaceData.photo_url || "",
            acceptingClients: marketplaceData.accepting_clients,
            published: marketplaceData.published,
          }
        : emptyMarketplaceForm,
    );
    setPhotoPath(marketplaceData?.photo_path || "");

    const { data: linkData } = await supabase
      .from("caregivers")
      .select("id, family_id, full_name, role, photo_path, status, families(name)")
      .eq("auth_user_id", authData.user.id)
      .order("created_at", { ascending: true });

    const loadedLinks = (linkData || []) as CaregiverLink[];
    setLinks(loadedLinks);
    const caregiverIds = loadedLinks.map((link) => link.id);

    if (marketplaceData?.photo_path) {
      const { data: signedPhoto } = await supabase.storage
        .from(CAREGIVER_MARKETPLACE_PHOTO_BUCKET)
        .createSignedUrl(marketplaceData.photo_path, 60 * 60);
      setCaregiverPhotoUrl(signedPhoto?.signedUrl || "");
    } else {
      setCaregiverPhotoUrl(marketplaceData?.photo_url || accountProfile.avatar_url || "");
    }

    const { data: ratingData } = await supabase
      .from("caregiver_ratings")
      .select("rating")
      .eq("caregiver_user_id", authData.user.id);
    const ratingValues = (ratingData || []).map((item) => item.rating);
    setRatingCount(ratingValues.length);
    setRatingAverage(
      ratingValues.length > 0
        ? ratingValues.reduce((total, value) => total + value, 0) / ratingValues.length
        : null,
    );

    if (caregiverIds.length === 0) {
      setSessions([]);
      setDependents([]);
      setLoading(false);
      return;
    }

    const { data: sessionData } = await supabase
      .from("care_sessions")
      .select("id, family_id, dependent_id, caregiver_id, title, care_type, caregiver_name, status, starts_at, ends_at, actual_started_at, actual_ended_at, notes, instructions, planned_actions")
      .in("caregiver_id", caregiverIds)
      .order("starts_at", { ascending: true });

    const loadedSessions = ((sessionData || []) as CareSession[]).map((session) => ({
      ...session,
      planned_actions: Array.isArray(session.planned_actions) ? session.planned_actions : [],
    }));
    setSessions(loadedSessions);

    const dependentIds = [...new Set(loadedSessions.map((session) => session.dependent_id))];
    if (dependentIds.length > 0) {
      const { data: dependentData } = await supabase
        .from("dependents")
        .select("id, name, type, photo_url")
        .in("id", dependentIds);
      setDependents((dependentData || []) as Dependent[]);
    }

    const sessionIds = loadedSessions.map((session) => session.id);
    if (sessionIds.length > 0) {
      const { data: chatData } = await supabase
        .from("care_chats")
        .select("id, family_id, care_session_id, title, caregiver_role")
        .in("care_session_id", sessionIds)
        .order("updated_at", { ascending: false });
      const loadedChats = (chatData || []) as CareChat[];
      setChats(loadedChats);
      setActiveChatId((current) => current || loadedChats[0]?.id || "");

      if (loadedChats.length > 0) {
        const { data: messageData } = await supabase
          .from("care_messages")
          .select("id, chat_id, sender_name, sender_role, body, created_at")
          .in("chat_id", loadedChats.map((chat) => chat.id))
          .order("created_at", { ascending: true });
        setMessages((messageData || []) as CareMessage[]);
      }
    }

    setLoading(false);
  }

  useEffect(() => {
    loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
  }, [photoPreview]);

  const dependentById = useMemo(
    () => Object.fromEntries(dependents.map((dependent) => [dependent.id, dependent])),
    [dependents],
  );
  const linkById = useMemo(() => Object.fromEntries(links.map((link) => [link.id, link])), [links]);
  const now = new Date();
  const todayKey = now.toDateString();
  const todaySessions = sessions.filter((session) => session.status !== "cancelled" && session.starts_at && new Date(session.starts_at).toDateString() === todayKey);
  const upcomingSessions = sessions.filter((session) => session.status !== "cancelled" && (!session.starts_at || new Date(session.starts_at) >= now || session.status === "active"));
  const logSessions = sessions.filter((session) => session.status === "active" || session.status === "completed");
  const activeChat = chats.find((chat) => chat.id === activeChatId) || null;
  const activeMessages = messages.filter((item) => item.chat_id === activeChatId);
  const selectedRequest = sessions.find((session) => session.id === selectedRequestId) || null;
  const initials = (profile?.display_name || "C").slice(0, 1).toUpperCase();

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeChat || !draft.trim() || !userId) return;

    setSaving(true);
    const relatedSession = sessions.find((session) => session.id === activeChat.care_session_id);
    const { data, error } = await supabase
      .from("care_messages")
      .insert({
        chat_id: activeChat.id,
        family_id: activeChat.family_id,
        care_session_id: activeChat.care_session_id,
        dependent_id: relatedSession?.dependent_id || null,
        sender_role: "caregiver",
        sender_name: profile?.display_name || "Caregiver",
        body: draft.trim(),
        message_type: "text",
        created_by: userId,
      })
      .select("id, chat_id, sender_name, sender_role, body, created_at")
      .maybeSingle();
    setSaving(false);

    if (error || !data) {
      setMessage(error?.message || "Message could not be sent.");
      return;
    }

    setMessages((current) => [...current, data as CareMessage]);
    setDraft("");
  }

  async function respondToCareRequest(session: CareSession, nextStatus: "scheduled" | "cancelled") {
    setRespondingSessionId(session.id);
    setMessage("");

    const { data, error } = await supabase
      .from("care_sessions")
      .update({ status: nextStatus })
      .eq("id", session.id)
      .eq("family_id", session.family_id)
      .eq("status", "pending")
      .select("id, family_id, dependent_id, caregiver_id, title, care_type, caregiver_name, status, starts_at, ends_at, actual_started_at, actual_ended_at, notes, instructions, planned_actions")
      .maybeSingle();

    setRespondingSessionId("");

    if (error || !data) {
      setMessage(error?.message || "This care request could not be updated.");
      return;
    }

    const updatedSession = data as CareSession;
    updatedSession.planned_actions = Array.isArray(updatedSession.planned_actions) ? updatedSession.planned_actions : [];
    setSessions((current) => current.map((item) => (item.id === updatedSession.id ? updatedSession : item)));
    setSelectedRequestId("");
    setMessage(nextStatus === "scheduled" ? "Care request confirmed." : "Care request declined.");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !profileName.trim()) {
      setMessage("Add your full name before saving the profile.");
      return;
    }

    setSaving(true);
    setMessage("");
    const now = new Date().toISOString();
    let nextPhotoUrl = removePhoto ? "" : marketplaceForm.photoUrl.trim();
    let nextPhotoPath = removePhoto ? "" : photoPath;
    let uploadedPhotoPath = "";

    try {
      if (photoFile) {
        const extension = photoFile.type === "image/png" ? "png" : photoFile.type === "image/webp" ? "webp" : "jpg";
        uploadedPhotoPath = `${userId}/profile-${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from(CAREGIVER_MARKETPLACE_PHOTO_BUCKET)
          .upload(uploadedPhotoPath, photoFile, { cacheControl: "3600", upsert: false });

        if (uploadError) throw uploadError;

        nextPhotoUrl = "";
        nextPhotoPath = uploadedPhotoPath;
      }

      const [{ error: accountError }, { error: marketplaceError }] = await Promise.all([
        supabase
          .from("account_profiles")
          .update({
            display_name: profileName.trim(),
            phone: profilePhone.trim() || null,
            avatar_url: nextPhotoPath ? null : nextPhotoUrl || null,
            onboarding_completed: true,
            updated_at: now,
          })
          .eq("user_id", userId),
        supabase
          .from("caregiver_marketplace_profiles")
          .upsert({
            user_id: userId,
            display_name: profileName.trim(),
            headline: marketplaceForm.headline.trim(),
            bio: marketplaceForm.bio.trim(),
            primary_role: marketplaceForm.primaryRole.trim(),
            services: marketplaceForm.services,
            hourly_rate: marketplaceForm.hourlyRate ? Number(marketplaceForm.hourlyRate) : null,
            currency: "USD",
            years_experience: Number(marketplaceForm.yearsExperience) || 0,
            city: marketplaceForm.city.trim(),
            state: marketplaceForm.state.trim(),
            availability_text: marketplaceForm.availability.trim(),
            photo_url: nextPhotoUrl || null,
            photo_path: nextPhotoPath || null,
            accepting_clients: marketplaceForm.acceptingClients,
            published: marketplaceForm.published,
            updated_at: now,
          }, { onConflict: "user_id" }),
      ]);

      const error = accountError || marketplaceError;
      if (error) throw error;

      if (photoPath && photoPath !== nextPhotoPath && (photoFile || removePhoto)) {
        await supabase.storage.from(CAREGIVER_MARKETPLACE_PHOTO_BUCKET).remove([photoPath]);
      }

      let displayPhotoUrl = nextPhotoUrl;
      if (nextPhotoPath) {
        const { data: signedPhoto } = await supabase.storage
          .from(CAREGIVER_MARKETPLACE_PHOTO_BUCKET)
          .createSignedUrl(nextPhotoPath, 60 * 60);
        displayPhotoUrl = signedPhoto?.signedUrl || "";
      }

      setMarketplaceForm((current) => ({ ...current, photoUrl: nextPhotoUrl }));
      setPhotoPath(nextPhotoPath);
      setPhotoFile(null);
      setPhotoPreview("");
      setRemovePhoto(false);
      setPhotoInputKey((current) => current + 1);
      setMessage(marketplaceForm.published ? "Profile saved and published in the marketplace." : "Profile draft saved.");

      if (profile) {
        setProfile({
          ...profile,
          display_name: profileName.trim(),
          phone: profilePhone.trim() || null,
          avatar_url: nextPhotoPath ? null : nextPhotoUrl || null,
        });
      }
      setCaregiverPhotoUrl(displayPhotoUrl);
    } catch (error) {
      if (uploadedPhotoPath) {
        await supabase.storage.from(CAREGIVER_MARKETPLACE_PHOTO_BUCKET).remove([uploadedPhotoPath]);
      }
      setMessage(error instanceof Error ? error.message : "Profile could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!CAREGIVER_PHOTO_TYPES.includes(file.type)) {
      setMessage("Please choose a JPG, PNG or WebP image.");
      event.target.value = "";
      return;
    }

    if (file.size > CAREGIVER_PHOTO_MAX_SIZE) {
      setMessage("The profile photo must be 5 MB or smaller.");
      event.target.value = "";
      return;
    }

    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setRemovePhoto(false);
    setMessage("");
  }

  function markPhotoForRemoval() {
    setPhotoFile(null);
    setPhotoPreview("");
    setRemovePhoto(true);
    setPhotoInputKey((current) => current + 1);
    setMessage("");
  }

  function toggleMarketplaceService(service: string) {
    setMarketplaceForm((current) => ({
      ...current,
      services: current.services.includes(service)
        ? current.services.filter((item) => item !== service)
        : [...current.services, service],
    }));
  }

  async function logout() {
    await supabase.auth.signOut();
    router.push("/sign-in");
  }

  function renderSessionCard(session: CareSession, showOpen = true) {
    const dependent = dependentById[session.dependent_id];
    const familyName = getFamilyName(linkById[session.caregiver_id || ""]);
    return (
      <article key={session.id} className="rounded-[28px] border border-blue-100 bg-white p-5 shadow-sm">
        <div className="flex items-start gap-4">
          {dependent?.photo_url ? (
            <img src={dependent.photo_url} alt={dependent.name} className="h-14 w-14 rounded-[20px] object-cover" />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[20px] bg-blue-50 text-lg font-black text-[#2563EB]">{dependent?.name.slice(0, 1) || "C"}</div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-black text-[#0F172A]">{dependent?.name || "Loved one"}</h3>
                <p className="mt-1 text-sm font-semibold text-[#64748B]">{session.title || session.care_type || "Care session"}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${session.status === "pending" ? "bg-amber-50 text-amber-700" : session.status === "active" ? "bg-emerald-50 text-[#16A34A]" : session.status === "completed" ? "bg-slate-100 text-[#64748B]" : "bg-blue-50 text-[#2563EB]"}`}>
                {session.status === "pending" ? "Awaiting your response" : session.status === "scheduled" ? "Confirmed" : session.status}
              </span>
            </div>
            <p className="mt-3 text-sm font-bold text-[#0F172A]">{formatSessionDate(session.starts_at)}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-2xl bg-[#F8FAFC] px-3 py-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8]">Start</p>
                <p className="mt-0.5 text-sm font-black text-[#0F172A]">{formatSessionTime(session.starts_at)}</p>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] px-3 py-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8]">Finish</p>
                <p className="mt-0.5 text-sm font-black text-[#0F172A]">{formatSessionTime(session.ends_at)}</p>
              </div>
            </div>
            <p className="mt-1 text-xs font-semibold text-[#64748B]">{familyName}</p>
            {session.instructions && <p className="mt-3 line-clamp-2 rounded-2xl bg-[#F8FAFC] p-3 text-sm leading-6 text-[#64748B]">{session.instructions}</p>}
            {session.status === "pending" && (
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedRequestId(session.id)}
                  className="rounded-full bg-blue-50 px-4 py-2 text-xs font-bold text-[#2563EB]"
                >
                  View details
                </button>
                <button
                  type="button"
                  onClick={() => respondToCareRequest(session, "scheduled")}
                  disabled={respondingSessionId === session.id}
                  className="rounded-full bg-[#2563EB] px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {respondingSessionId === session.id ? "Saving..." : "Confirm"}
                </button>
                <button
                  type="button"
                  onClick={() => respondToCareRequest(session, "cancelled")}
                  disabled={respondingSessionId === session.id}
                  className="rounded-full border border-red-100 bg-red-50 px-4 py-2 text-xs font-bold text-[#EF4444] disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  Decline
                </button>
              </div>
            )}
            {showOpen && session.status !== "pending" && session.status !== "cancelled" && (
              <button onClick={() => router.push(`/care-log/${session.id}`)} className="mt-4 rounded-full bg-[#2563EB] px-4 py-2 text-xs font-bold text-white">Open Care Log</button>
            )}
          </div>
        </div>
      </article>
    );
  }

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm font-semibold text-[#64748B]">Loading caregiver workspace...</main>;
  }

  return (
    <main className="min-h-screen bg-[#F8FAFC] pb-28 text-[#0F172A]">
      <header className="sticky top-0 z-30 border-b border-blue-100 bg-white/95 px-5 py-4 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <button onClick={() => router.push("/caregiver")} className="text-left"><CareOSLogo /></button>
          <nav className="hidden rounded-full bg-[#F8FAFC] p-1 md:flex">
            {navigation.map((item) => (
              <button key={item.id} onClick={() => router.push(item.href)} className={`rounded-full px-5 py-2.5 text-sm font-bold ${activeSection === item.id ? "bg-[#2563EB] text-white shadow-lg shadow-blue-200" : "text-[#64748B]"}`}>{item.label}</button>
            ))}
          </nav>
          <div className="relative">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((open) => !open)}
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-3 rounded-[22px] border border-blue-100 bg-white p-2 pr-4 shadow-sm transition hover:bg-blue-50"
            >
              {caregiverPhotoUrl ? <img src={caregiverPhotoUrl} alt={profile?.display_name || "Caregiver"} className="h-10 w-10 rounded-2xl object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#2563EB] font-black text-white">{initials}</span>}
              <span className="hidden text-sm font-black sm:block">{profile?.display_name}</span>
              <span aria-hidden="true" className={`text-xs text-[#64748B] transition ${accountMenuOpen ? "rotate-180" : ""}`}>⌄</span>
            </button>

            {accountMenuOpen && (
              <div role="menu" className="absolute right-0 mt-3 w-56 rounded-[24px] border border-blue-100 bg-white p-2 shadow-2xl shadow-blue-100/70">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    router.push("/caregiver/profile");
                  }}
                  className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-bold text-[#64748B] transition hover:bg-blue-50 hover:text-[#2563EB]"
                >
                  Profile
                  <span aria-hidden="true">→</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={logout}
                  className="mt-1 flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-bold text-[#EF4444] transition hover:bg-red-50"
                >
                  Sign Out
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-5 py-8">
        {links.length === 0 && activeSection !== "profile" ? (
          <section className="mx-auto max-w-xl rounded-[36px] border border-blue-100 bg-white p-8 text-center shadow-xl shadow-blue-100/50">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[28px] bg-blue-50 text-3xl">★</div>
            <h1 className="mt-6 text-3xl font-black">Build your marketplace profile</h1>
            <p className="mt-3 leading-7 text-[#64748B]">Add your services, experience, price and availability. Families can then discover and add you directly.</p>
            <button onClick={() => router.push("/caregiver/profile")} className="mt-6 rounded-full bg-[#2563EB] px-6 py-3 text-sm font-bold text-white">Complete profile</button>
          </section>
        ) : (
          <>
            <section className="rounded-[36px] border border-blue-100 bg-gradient-to-br from-white via-blue-50 to-emerald-50 p-7 shadow-xl shadow-blue-100/45">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-[#2563EB]">Caregiver workspace</p>
              <div className="mt-3 flex flex-wrap items-end justify-between gap-5">
                <div><h1 className="text-4xl font-black">{activeSection === "today" ? `Hello, ${profile?.display_name}` : navigation.find((item) => item.id === activeSection)?.label}</h1><p className="mt-2 font-semibold text-[#64748B]">Only assigned families and care sessions appear here.</p></div>
                <div className="rounded-[24px] bg-white p-4 shadow-sm"><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#64748B]">Your rating</p><p className="mt-1 text-2xl font-black text-[#2563EB]">★ {ratingAverage ? ratingAverage.toFixed(1) : "—"} <span className="text-sm text-[#64748B]">({ratingCount})</span></p></div>
              </div>
            </section>

            {message && activeSection !== "profile" && (
              <p className="mt-4 rounded-2xl bg-blue-50 p-4 text-sm font-semibold text-[#2563EB]">{message}</p>
            )}

            {activeSection === "today" && <section className="mt-6"><h2 className="text-2xl font-black">Today&apos;s care</h2><div className="mt-4 grid gap-4 md:grid-cols-2">{todaySessions.length ? todaySessions.map((session) => renderSessionCard(session)) : <p className="rounded-[28px] border border-dashed border-blue-200 bg-white p-8 text-[#64748B]">No care assigned for today.</p>}</div></section>}
            {activeSection === "schedule" && <section className="mt-6"><h2 className="text-2xl font-black">Upcoming sessions</h2><div className="mt-4 grid gap-4 md:grid-cols-2">{upcomingSessions.length ? upcomingSessions.map((session) => renderSessionCard(session)) : <p className="rounded-[28px] bg-white p-8 text-[#64748B]">No upcoming sessions.</p>}</div></section>}
            {activeSection === "care-log" && <section className="mt-6"><h2 className="text-2xl font-black">Your Care Logs</h2><div className="mt-4 grid gap-4 md:grid-cols-2">{logSessions.length ? logSessions.map((session) => renderSessionCard(session)) : <p className="rounded-[28px] bg-white p-8 text-[#64748B]">Care Logs will appear after care starts.</p>}</div></section>}
            {activeSection === "messages" && (
              <section className="mt-6 grid gap-4 lg:grid-cols-[0.38fr_0.62fr]">
                <div className="rounded-[30px] border border-blue-100 bg-white p-4">{chats.length ? chats.map((chat) => <button key={chat.id} onClick={() => setActiveChatId(chat.id)} className={`mb-2 w-full rounded-[20px] p-4 text-left ${chat.id === activeChatId ? "bg-blue-50 text-[#2563EB]" : "bg-[#F8FAFC]"}`}><span className="font-black">{chat.title}</span><span className="mt-1 block text-xs text-[#64748B]">{chat.caregiver_role}</span></button>) : <p className="p-4 text-sm text-[#64748B]">No session chats yet.</p>}</div>
                <div className="rounded-[30px] border border-blue-100 bg-white p-5"><h2 className="text-xl font-black">{activeChat?.title || "Messages"}</h2><div className="mt-5 min-h-[280px] space-y-3">{activeMessages.map((item) => <div key={item.id} className={`max-w-[85%] rounded-[20px] p-4 ${item.sender_role === "caregiver" ? "ml-auto bg-[#2563EB] text-white" : "bg-[#F8FAFC]"}`}><p className="text-xs font-bold opacity-70">{item.sender_name || item.sender_role}</p><p className="mt-1 text-sm leading-6">{item.body}</p></div>)}</div>{activeChat && <form onSubmit={sendMessage} className="mt-4 flex gap-2"><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Write a message" className="min-w-0 flex-1 rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none" /><button disabled={saving} className="rounded-2xl bg-[#2563EB] px-5 font-bold text-white">Send</button></form>}</div>
              </section>
            )}
            {activeSection === "profile" && (
              <section className="mt-6 grid gap-5 lg:grid-cols-[0.34fr_0.66fr]">
                <aside className="h-fit rounded-[30px] border border-blue-100 bg-white p-6 text-center shadow-sm">
                  {photoPreview || (!removePhoto && (marketplaceForm.photoUrl || caregiverPhotoUrl)) ? (
                    <img src={photoPreview || marketplaceForm.photoUrl || caregiverPhotoUrl} alt={profile?.display_name || "Caregiver"} className="mx-auto h-32 w-32 rounded-[38px] object-cover" />
                  ) : (
                    <div className="mx-auto flex h-32 w-32 items-center justify-center rounded-[38px] bg-[#2563EB] text-4xl font-black text-white">{initials}</div>
                  )}
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <label className="cursor-pointer rounded-full bg-[#2563EB] px-4 py-2 text-xs font-bold text-white">
                      {photoPreview || marketplaceForm.photoUrl || caregiverPhotoUrl ? "Change photo" : "Add photo"}
                      <input key={photoInputKey} type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoChange} className="sr-only" />
                    </label>
                    {(photoPreview || (!removePhoto && (marketplaceForm.photoUrl || caregiverPhotoUrl))) && (
                      <button type="button" onClick={markPhotoForRemoval} className="rounded-full bg-red-50 px-4 py-2 text-xs font-bold text-[#EF4444]">Remove</button>
                    )}
                  </div>
                  <p className="mt-2 text-[11px] font-medium text-[#94A3B8]">JPG, PNG or WebP · up to 5 MB</p>
                  <h2 className="mt-4 text-2xl font-black">{profileName || profile?.display_name}</h2>
                  <p className="mt-2 font-bold text-[#2563EB]">{marketplaceForm.primaryRole}</p>
                  <div className="mt-5 rounded-[22px] bg-blue-50 p-4">
                    <p className="text-2xl font-black text-[#2563EB]">★ {ratingAverage ? ratingAverage.toFixed(1) : "—"}</p>
                    <p className="mt-1 text-xs font-semibold text-[#64748B]">{ratingCount} verified CareOS {ratingCount === 1 ? "rating" : "ratings"}</p>
                  </div>
                  <div className={`mt-4 rounded-full px-4 py-2 text-xs font-black ${marketplaceForm.published ? "bg-emerald-50 text-[#16A34A]" : "bg-slate-100 text-[#64748B]"}`}>
                    {marketplaceForm.published ? "Visible in marketplace" : "Private draft"}
                  </div>
                  <p className="mt-4 text-sm leading-6 text-[#64748B]">Connected to {links.length} {links.length === 1 ? "family" : "families"}</p>
                </aside>

                <form onSubmit={saveProfile} className="rounded-[30px] border border-blue-100 bg-white p-6 shadow-sm md:p-8">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div><p className="text-xs font-black uppercase tracking-[0.16em] text-[#2563EB]">Public profile</p><h2 className="mt-1 text-3xl font-black">Marketplace details</h2></div>
                    <label className="flex cursor-pointer items-center gap-3 rounded-full bg-[#F8FAFC] px-4 py-3 text-sm font-bold">
                      <input type="checkbox" checked={marketplaceForm.published} onChange={(event) => setMarketplaceForm((current) => ({ ...current, published: event.target.checked }))} className="h-4 w-4 accent-[#2563EB]" />
                      Publish profile
                    </label>
                  </div>

                  <div className="mt-7 grid gap-5 md:grid-cols-2">
                    <label className="text-sm font-bold">Full name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold">Phone <span className="font-medium text-[#64748B]">(private)</span><input value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)} className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold md:col-span-2">Primary role<input value={marketplaceForm.primaryRole} onChange={(event) => setMarketplaceForm((current) => ({ ...current, primaryRole: event.target.value }))} placeholder="Nanny, Pet Sitter, Elder Caregiver..." className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold md:col-span-2">Headline<input value={marketplaceForm.headline} onChange={(event) => setMarketplaceForm((current) => ({ ...current, headline: event.target.value }))} placeholder="Calm, experienced caregiver for children and pets" maxLength={160} className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold md:col-span-2">About you<textarea value={marketplaceForm.bio} onChange={(event) => setMarketplaceForm((current) => ({ ...current, bio: event.target.value }))} placeholder="Tell families about your experience, approach and what makes your care special." maxLength={2000} className="mt-2 min-h-36 w-full resize-y rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 leading-6 outline-none focus:border-[#2563EB]" /></label>
                  </div>

                  <div className="mt-6">
                    <p className="text-sm font-bold">Services</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {marketplaceServiceOptions.map((service) => (
                        <button key={service} type="button" onClick={() => toggleMarketplaceService(service)} className={`rounded-full px-4 py-2 text-xs font-bold transition ${marketplaceForm.services.includes(service) ? "bg-[#2563EB] text-white" : "bg-blue-50 text-[#2563EB]"}`}>{service}</button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-6 grid gap-5 md:grid-cols-2">
                    <label className="text-sm font-bold">Hourly rate, USD<input type="number" min="0" max="10000" step="1" value={marketplaceForm.hourlyRate} onChange={(event) => setMarketplaceForm((current) => ({ ...current, hourlyRate: event.target.value }))} placeholder="25" className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold">Years of experience<input type="number" min="0" max="80" value={marketplaceForm.yearsExperience} onChange={(event) => setMarketplaceForm((current) => ({ ...current, yearsExperience: event.target.value }))} className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold">City<input value={marketplaceForm.city} onChange={(event) => setMarketplaceForm((current) => ({ ...current, city: event.target.value }))} placeholder="Los Angeles" className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold">State<input value={marketplaceForm.state} onChange={(event) => setMarketplaceForm((current) => ({ ...current, state: event.target.value }))} placeholder="CA" className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none focus:border-[#2563EB]" /></label>
                    <label className="text-sm font-bold md:col-span-2">Availability<textarea value={marketplaceForm.availability} onChange={(event) => setMarketplaceForm((current) => ({ ...current, availability: event.target.value }))} placeholder="Weekdays after 3 PM, weekends and overnight care" maxLength={500} className="mt-2 min-h-24 w-full resize-y rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 leading-6 outline-none focus:border-[#2563EB]" /></label>
                  </div>

                  <label className="mt-6 flex cursor-pointer items-center gap-3 rounded-[22px] bg-emerald-50 p-4 text-sm font-bold text-[#166534]"><input type="checkbox" checked={marketplaceForm.acceptingClients} onChange={(event) => setMarketplaceForm((current) => ({ ...current, acceptingClients: event.target.checked }))} className="h-4 w-4 accent-[#22C55E]" />I am accepting new clients</label>
                  <button disabled={saving} className="mt-6 rounded-2xl bg-[#2563EB] px-7 py-4 font-bold text-white shadow-lg shadow-blue-200 disabled:opacity-60">{saving ? "Saving..." : marketplaceForm.published ? "Save and publish" : "Save draft"}</button>
                  {message && <p className="mt-4 rounded-2xl bg-blue-50 p-4 text-sm font-semibold text-[#2563EB]">{message}</p>}
                </form>
              </section>
            )}
          </>
        )}
      </section>

      {selectedRequest && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="care-request-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-sm"
          onClick={() => setSelectedRequestId("")}
        >
          <section
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[34px] border border-blue-100 bg-white p-6 shadow-2xl md:p-8"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.16em] text-[#2563EB]">Care request</p>
                <h2 id="care-request-title" className="mt-2 text-3xl font-black text-[#0F172A]">
                  {selectedRequest.title || selectedRequest.care_type || "Care session"}
                </h2>
                <p className="mt-2 font-semibold text-[#64748B]">
                  {dependentById[selectedRequest.dependent_id]?.name || "Loved one"} · {getFamilyName(linkById[selectedRequest.caregiver_id || ""])}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRequestId("")}
                aria-label="Close care request"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F8FAFC] text-xl font-bold text-[#64748B]"
              >
                ×
              </button>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-4">
              <div className="rounded-[22px] bg-blue-50 p-4 sm:col-span-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#64748B]">Date</p>
                <p className="mt-1 font-black text-[#0F172A]">{formatSessionDate(selectedRequest.starts_at)}</p>
              </div>
              <div className="rounded-[22px] bg-[#F8FAFC] p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#64748B]">Start</p>
                <p className="mt-1 font-black text-[#0F172A]">{formatSessionTime(selectedRequest.starts_at)}</p>
              </div>
              <div className="rounded-[22px] bg-[#F8FAFC] p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#64748B]">Finish</p>
                <p className="mt-1 font-black text-[#0F172A]">{formatSessionTime(selectedRequest.ends_at)}</p>
              </div>
            </div>

            <div className="mt-3 rounded-[22px] bg-emerald-50 p-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#64748B]">Estimated duration</p>
              <p className="mt-1 font-black text-[#0F172A]">{formatDuration(selectedRequest.starts_at, selectedRequest.ends_at)}</p>
            </div>

            <div className="mt-6">
              <h3 className="text-xl font-black text-[#0F172A]">What needs to be done</h3>
              {selectedRequest.planned_actions.length ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {selectedRequest.planned_actions.map((action) => (
                    <div key={action.id} className="rounded-[22px] border border-blue-100 bg-[#F8FAFC] p-4">
                      <p className="font-black text-[#0F172A]">{action.label}</p>
                      {action.notes && <p className="mt-1 text-sm leading-6 text-[#64748B]">{action.notes}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 rounded-[22px] bg-[#F8FAFC] p-4 text-sm font-semibold text-[#64748B]">No individual care actions were added.</p>
              )}
            </div>

            <div className="mt-6">
              <h3 className="text-xl font-black text-[#0F172A]">Care instructions</h3>
              <p className="mt-3 whitespace-pre-wrap rounded-[22px] bg-[#F8FAFC] p-4 text-sm leading-7 text-[#64748B]">
                {selectedRequest.notes || selectedRequest.instructions || "No additional instructions were added."}
              </p>
            </div>

            {selectedRequest.status === "pending" && (
              <div className="mt-7 flex flex-col-reverse gap-3 border-t border-blue-100 pt-6 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => respondToCareRequest(selectedRequest, "cancelled")}
                  disabled={respondingSessionId === selectedRequest.id}
                  className="rounded-full border border-red-100 bg-red-50 px-6 py-3 text-sm font-bold text-[#EF4444] disabled:opacity-50"
                >
                  Decline request
                </button>
                <button
                  type="button"
                  onClick={() => respondToCareRequest(selectedRequest, "scheduled")}
                  disabled={respondingSessionId === selectedRequest.id}
                  className="rounded-full bg-[#2563EB] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-blue-200 disabled:bg-slate-300"
                >
                  {respondingSessionId === selectedRequest.id ? "Saving..." : "Confirm care"}
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      <nav className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 border-t border-blue-100 bg-white/95 p-2 backdrop-blur-xl md:hidden">{navigation.map((item) => <button key={item.id} onClick={() => router.push(item.href)} className={`rounded-2xl p-2 text-[10px] font-bold ${activeSection === item.id ? "bg-blue-50 text-[#2563EB]" : "text-[#64748B]"}`}>{item.label}</button>)}</nav>
    </main>
  );
}
