"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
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
  status: "scheduled" | "active" | "completed" | "cancelled";
  starts_at: string | null;
  ends_at: string | null;
  actual_started_at: string | null;
  actual_ended_at: string | null;
  instructions: string | null;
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
      <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border-[4px] border-[#2563EB] bg-white text-[#22C55E] shadow-lg shadow-blue-100">♥</div>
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
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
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

    const { data: linkData } = await supabase
      .from("caregivers")
      .select("id, family_id, full_name, role, photo_path, status, families(name)")
      .eq("auth_user_id", authData.user.id)
      .order("created_at", { ascending: true });

    const loadedLinks = (linkData || []) as CaregiverLink[];
    setLinks(loadedLinks);
    const caregiverIds = loadedLinks.map((link) => link.id);

    if (loadedLinks[0]?.photo_path) {
      const { data: photoData } = await supabase.storage
        .from("caregiver-photos")
        .createSignedUrl(loadedLinks[0].photo_path, 60 * 60);
      setCaregiverPhotoUrl(photoData?.signedUrl || "");
    } else {
      setCaregiverPhotoUrl(accountProfile.avatar_url || "");
    }

    if (caregiverIds.length === 0) {
      setSessions([]);
      setDependents([]);
      setLoading(false);
      return;
    }

    const { data: sessionData } = await supabase
      .from("care_sessions")
      .select("id, family_id, dependent_id, caregiver_id, title, care_type, caregiver_name, status, starts_at, ends_at, actual_started_at, actual_ended_at, instructions")
      .in("caregiver_id", caregiverIds)
      .order("starts_at", { ascending: true });

    const loadedSessions = (sessionData || []) as CareSession[];
    setSessions(loadedSessions);

    const dependentIds = [...new Set(loadedSessions.map((session) => session.dependent_id))];
    if (dependentIds.length > 0) {
      const { data: dependentData } = await supabase
        .from("dependents")
        .select("id, name, type, photo_url")
        .in("id", dependentIds);
      setDependents((dependentData || []) as Dependent[]);
    }

    const { data: ratingData } = await supabase
      .from("caregiver_ratings")
      .select("rating")
      .in("caregiver_id", caregiverIds);
    const ratingValues = (ratingData || []).map((item) => item.rating);
    setRatingCount(ratingValues.length);
    setRatingAverage(
      ratingValues.length > 0
        ? ratingValues.reduce((total, value) => total + value, 0) / ratingValues.length
        : null,
    );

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

  const dependentById = useMemo(
    () => Object.fromEntries(dependents.map((dependent) => [dependent.id, dependent])),
    [dependents],
  );
  const linkById = useMemo(() => Object.fromEntries(links.map((link) => [link.id, link])), [links]);
  const now = new Date();
  const todayKey = now.toDateString();
  const todaySessions = sessions.filter((session) => session.starts_at && new Date(session.starts_at).toDateString() === todayKey);
  const upcomingSessions = sessions.filter((session) => !session.starts_at || new Date(session.starts_at) >= now || session.status === "active");
  const logSessions = sessions.filter((session) => session.status === "active" || session.status === "completed");
  const activeChat = chats.find((chat) => chat.id === activeChatId) || null;
  const activeMessages = messages.filter((item) => item.chat_id === activeChatId);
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

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !profileName.trim()) return;
    setSaving(true);
    const { error } = await supabase
      .from("account_profiles")
      .update({
        display_name: profileName.trim(),
        phone: profilePhone.trim() || null,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId);
    setSaving(false);
    setMessage(error ? error.message : "Profile saved.");
    if (!error && profile) setProfile({ ...profile, display_name: profileName.trim(), phone: profilePhone.trim() || null });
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
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${session.status === "active" ? "bg-emerald-50 text-[#16A34A]" : session.status === "completed" ? "bg-slate-100 text-[#64748B]" : "bg-blue-50 text-[#2563EB]"}`}>{session.status}</span>
            </div>
            <p className="mt-3 text-sm font-bold text-[#0F172A]">{formatSessionDate(session.starts_at)}</p>
            <p className="mt-1 text-xs font-semibold text-[#64748B]">{familyName}</p>
            {session.instructions && <p className="mt-3 line-clamp-2 rounded-2xl bg-[#F8FAFC] p-3 text-sm leading-6 text-[#64748B]">{session.instructions}</p>}
            {showOpen && (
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
          <button onClick={() => router.push("/caregiver")}><CareOSLogo /></button>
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
        {links.length === 0 ? (
          <section className="mx-auto max-w-xl rounded-[36px] border border-blue-100 bg-white p-8 text-center shadow-xl shadow-blue-100/50">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[28px] bg-blue-50 text-3xl">✉</div>
            <h1 className="mt-6 text-3xl font-black">Your caregiver profile is ready</h1>
            <p className="mt-3 leading-7 text-[#64748B]">Ask a family to add your confirmed email to their CareOS care team. The invitation will connect automatically after sign in.</p>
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

            {activeSection === "today" && <section className="mt-6"><h2 className="text-2xl font-black">Today&apos;s care</h2><div className="mt-4 grid gap-4 md:grid-cols-2">{todaySessions.length ? todaySessions.map((session) => renderSessionCard(session)) : <p className="rounded-[28px] border border-dashed border-blue-200 bg-white p-8 text-[#64748B]">No care assigned for today.</p>}</div></section>}
            {activeSection === "schedule" && <section className="mt-6"><h2 className="text-2xl font-black">Upcoming sessions</h2><div className="mt-4 grid gap-4 md:grid-cols-2">{upcomingSessions.length ? upcomingSessions.map((session) => renderSessionCard(session)) : <p className="rounded-[28px] bg-white p-8 text-[#64748B]">No upcoming sessions.</p>}</div></section>}
            {activeSection === "care-log" && <section className="mt-6"><h2 className="text-2xl font-black">Your Care Logs</h2><div className="mt-4 grid gap-4 md:grid-cols-2">{logSessions.length ? logSessions.map((session) => renderSessionCard(session)) : <p className="rounded-[28px] bg-white p-8 text-[#64748B]">Care Logs will appear after care starts.</p>}</div></section>}
            {activeSection === "messages" && (
              <section className="mt-6 grid gap-4 lg:grid-cols-[0.38fr_0.62fr]">
                <div className="rounded-[30px] border border-blue-100 bg-white p-4">{chats.length ? chats.map((chat) => <button key={chat.id} onClick={() => setActiveChatId(chat.id)} className={`mb-2 w-full rounded-[20px] p-4 text-left ${chat.id === activeChatId ? "bg-blue-50 text-[#2563EB]" : "bg-[#F8FAFC]"}`}><span className="font-black">{chat.title}</span><span className="mt-1 block text-xs text-[#64748B]">{chat.caregiver_role}</span></button>) : <p className="p-4 text-sm text-[#64748B]">No session chats yet.</p>}</div>
                <div className="rounded-[30px] border border-blue-100 bg-white p-5"><h2 className="text-xl font-black">{activeChat?.title || "Messages"}</h2><div className="mt-5 min-h-[280px] space-y-3">{activeMessages.map((item) => <div key={item.id} className={`max-w-[85%] rounded-[20px] p-4 ${item.sender_role === "caregiver" ? "ml-auto bg-[#2563EB] text-white" : "bg-[#F8FAFC]"}`}><p className="text-xs font-bold opacity-70">{item.sender_name || item.sender_role}</p><p className="mt-1 text-sm leading-6">{item.body}</p></div>)}</div>{activeChat && <form onSubmit={sendMessage} className="mt-4 flex gap-2"><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Write a message" className="min-w-0 flex-1 rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none" /><button disabled={saving} className="rounded-2xl bg-[#2563EB] px-5 font-bold text-white">Send</button></form>}</div>
              </section>
            )}
            {activeSection === "profile" && <section className="mt-6 grid gap-5 md:grid-cols-[0.42fr_0.58fr]"><div className="rounded-[30px] border border-blue-100 bg-white p-6 text-center">{caregiverPhotoUrl ? <img src={caregiverPhotoUrl} alt={profile?.display_name || "Caregiver"} className="mx-auto h-28 w-28 rounded-[34px] object-cover" /> : <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-[34px] bg-[#2563EB] text-4xl font-black text-white">{initials}</div>}<h2 className="mt-4 text-2xl font-black">{profile?.display_name}</h2><p className="mt-2 text-sm text-[#64748B]">Connected to {links.length} {links.length === 1 ? "family" : "families"}</p></div><form onSubmit={saveProfile} className="rounded-[30px] border border-blue-100 bg-white p-6"><h2 className="text-2xl font-black">Profile details</h2><label className="mt-5 block text-sm font-bold">Full name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none" /></label><label className="mt-4 block text-sm font-bold">Phone<input value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)} className="mt-2 w-full rounded-2xl border border-blue-100 bg-[#F8FAFC] p-4 outline-none" /></label><button disabled={saving} className="mt-5 rounded-2xl bg-[#2563EB] px-6 py-3 font-bold text-white">Save profile</button>{message && <p className="mt-4 text-sm font-semibold text-[#64748B]">{message}</p>}</form></section>}
          </>
        )}
      </section>

      <nav className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 border-t border-blue-100 bg-white/95 p-2 backdrop-blur-xl md:hidden">{navigation.map((item) => <button key={item.id} onClick={() => router.push(item.href)} className={`rounded-2xl p-2 text-[10px] font-bold ${activeSection === item.id ? "bg-blue-50 text-[#2563EB]" : "text-[#64748B]"}`}>{item.label}</button>)}</nav>
    </main>
  );
}
