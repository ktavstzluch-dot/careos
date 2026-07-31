"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ensureAccountProfile } from "@/lib/account";
import { caregiverSelect, type Caregiver } from "@/lib/caregivers";
import { supabase } from "@/lib/supabase";

type MarketplaceProfile = {
  user_id: string;
  display_name: string;
  headline: string;
  bio: string;
  primary_role: string;
  services: string[];
  hourly_rate: number | null;
  currency: string;
  years_experience: number;
  city: string;
  state: string;
  availability_text: string;
  photo_url: string | null;
  photo_path: string | null;
  accepting_clients: boolean;
};

type MarketplaceRating = {
  caregiver_user_id: string;
  rating: number;
  review_text: string | null;
  created_at: string;
};

type RatingSummary = {
  average: number;
  count: number;
  reviews: MarketplaceRating[];
};

const navItems = [
  { label: "Home", href: "/dashboard" },
  { label: "Schedule", href: "/schedule" },
  { label: "Care Log", href: "/care-log" },
  { label: "Messages", href: "/messages" },
  { label: "Profile", href: "/profile" },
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
        <div className="hidden text-xs font-medium text-[#64748B] sm:block">Trusted care for kids, pets and home</div>
      </div>
    </div>
  );
}

export default function CaregiverMarketplacePage() {
  const router = useRouter();
  const [profiles, setProfiles] = useState<MarketplaceProfile[]>([]);
  const [ratings, setRatings] = useState<Record<string, RatingSummary>>({});
  const [team, setTeam] = useState<Caregiver[]>([]);
  const [familyId, setFamilyId] = useState("");
  const [userId, setUserId] = useState("");
  const [displayName, setDisplayName] = useState("CareOS Family");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState("");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [service, setService] = useState("all");
  const [minimumRating, setMinimumRating] = useState(0);
  const [maximumRate, setMaximumRate] = useState("");
  const [sort, setSort] = useState<"rating" | "price-low" | "experience">("rating");

  useEffect(() => {
    async function loadMarketplace() {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) {
        router.push("/sign-in");
        return;
      }

      const account = await ensureAccountProfile(authData.user);
      if (account?.account_type === "caregiver") {
        router.replace("/caregiver/profile");
        return;
      }

      setUserId(authData.user.id);
      setDisplayName(account?.display_name || authData.user.email?.split("@")[0] || "CareOS Family");
      setAvatarUrl(account?.avatar_url || "");
      const { data: familyData } = await supabase
        .from("families")
        .select("id")
        .eq("owner_id", authData.user.id)
        .maybeSingle();

      if (!familyData) {
        setMessage("Create your family workspace before adding a caregiver.");
        setLoading(false);
        return;
      }

      setFamilyId(familyData.id);
      const [
        { data: profileData, error: profileError },
        { data: teamData, error: teamError },
      ] = await Promise.all([
        supabase
          .from("caregiver_marketplace_profiles")
          .select("user_id, display_name, headline, bio, primary_role, services, hourly_rate, currency, years_experience, city, state, availability_text, photo_url, photo_path, accepting_clients")
          .eq("published", true)
          .eq("accepting_clients", true)
          .order("display_name", { ascending: true }),
        supabase
          .from("caregivers")
          .select(caregiverSelect)
          .eq("family_id", familyData.id),
      ]);

      if (profileError) {
        setMessage(`Caregiver marketplace could not be loaded: ${profileError.message}`);
        setLoading(false);
        return;
      }

      if (teamError) {
        setMessage(`Your care team could not be loaded: ${teamError.message}`);
      }

      const loadedProfiles = (profileData || []) as MarketplaceProfile[];
      const profilesWithPhotos = await Promise.all(
        loadedProfiles.map(async (profile) => {
          if (!profile.photo_path) return profile;

          const { data: signedPhoto } = await supabase.storage
            .from("caregiver-photos")
            .createSignedUrl(profile.photo_path, 60 * 60);

          return { ...profile, photo_url: signedPhoto?.signedUrl || null };
        }),
      );
      setProfiles(profilesWithPhotos);
      setTeam((teamData || []) as Caregiver[]);

      if (loadedProfiles.length > 0) {
        const { data: ratingData, error: ratingError } = await supabase
          .from("caregiver_ratings")
          .select("caregiver_user_id, rating, review_text, created_at")
          .in("caregiver_user_id", loadedProfiles.map((profile) => profile.user_id))
          .order("created_at", { ascending: false });

        if (ratingError) {
          setMessage(`Caregiver ratings could not be loaded: ${ratingError.message}`);
        }

        const totals: Record<string, { total: number; items: MarketplaceRating[] }> = {};
        for (const item of (ratingData || []) as MarketplaceRating[]) {
          const current = totals[item.caregiver_user_id] || { total: 0, items: [] };
          current.total += item.rating;
          current.items.push(item);
          totals[item.caregiver_user_id] = current;
        }

        setRatings(
          Object.fromEntries(
            Object.entries(totals).map(([caregiverId, total]) => [
              caregiverId,
              {
                average: total.total / total.items.length,
                count: total.items.length,
                reviews: total.items.filter((item) => item.review_text).slice(0, 2),
              },
            ]),
          ),
        );
      }

      setLoading(false);
    }

    loadMarketplace();
  }, [router]);

  const services = useMemo(
    () => [...new Set(profiles.flatMap((profile) => profile.services))].sort(),
    [profiles],
  );

  const visibleProfiles = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const maximum = Number(maximumRate);

    return profiles
      .filter((profile) => {
        const rating = ratings[profile.user_id]?.average || 0;
        const haystack = [
          profile.display_name,
          profile.headline,
          profile.primary_role,
          profile.city,
          profile.state,
          ...profile.services,
        ].join(" ").toLowerCase();

        return (
          (!normalizedQuery || haystack.includes(normalizedQuery))
          && (service === "all" || profile.services.includes(service))
          && rating >= minimumRating
          && (!maximumRate || profile.hourly_rate === null || profile.hourly_rate <= maximum)
        );
      })
      .sort((first, second) => {
        if (sort === "price-low") return (first.hourly_rate ?? Number.MAX_SAFE_INTEGER) - (second.hourly_rate ?? Number.MAX_SAFE_INTEGER);
        if (sort === "experience") return second.years_experience - first.years_experience;
        return (ratings[second.user_id]?.average || 0) - (ratings[first.user_id]?.average || 0);
      });
  }, [maximumRate, minimumRating, profiles, query, ratings, service, sort]);

  const teamUserIds = useMemo(
    () => new Set(team.map((caregiver) => caregiver.auth_user_id).filter(Boolean)),
    [team],
  );

  async function addToTeam(profile: MarketplaceProfile) {
    if (!familyId || !userId || teamUserIds.has(profile.user_id)) return;
    setAddingId(profile.user_id);
    setMessage("");

    const { data, error } = await supabase
      .from("caregivers")
      .insert({
        id: crypto.randomUUID(),
        family_id: familyId,
        full_name: profile.display_name,
        role: profile.primary_role,
        phone: null,
        email: null,
        notes: profile.headline || profile.bio.slice(0, 300) || null,
        photo_path: null,
        marketplace_photo_url: profile.photo_path ? null : profile.photo_url,
        auth_user_id: profile.user_id,
        status: "active",
        created_by: userId,
      })
      .select(caregiverSelect)
      .maybeSingle();

    setAddingId("");
    if (error || !data) {
      setMessage(error?.message || "Caregiver could not be added.");
      return;
    }

    setTeam((current) => [...current, data as Caregiver]);
    setMessage(`${profile.display_name} was added to your care team and is ready for scheduling.`);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/sign-in");
  }

  const initials = displayName.slice(0, 1).toUpperCase();

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm font-semibold text-[#64748B]">Loading caregiver marketplace...</main>;
  }

  return (
    <main className="min-h-screen bg-[#F8FAFC] pb-24 text-[#0F172A]">
      <header className="sticky top-0 z-30 border-b border-blue-100 bg-white/95 px-5 py-4 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <button onClick={() => router.push("/dashboard")} className="text-left">
            <CareOSLogo />
          </button>
          <nav className="hidden rounded-full bg-[#F8FAFC] p-1 md:flex">
            {navItems.map((item) => <button key={item.label} onClick={() => router.push(item.href)} className={`rounded-full px-5 py-2.5 text-sm font-bold ${item.label === "Profile" ? "bg-[#2563EB] text-white" : "text-[#64748B]"}`}>{item.label}</button>)}
          </nav>
          <div className="relative">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((open) => !open)}
              aria-expanded={accountMenuOpen}
              aria-label="Open account menu"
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
              <span aria-hidden="true" className={`text-xs text-[#64748B] transition ${accountMenuOpen ? "rotate-180" : ""}`}>⌄</span>
            </button>

            {accountMenuOpen && (
              <div className="absolute right-0 mt-3 w-64 rounded-[24px] bg-white p-2 shadow-2xl shadow-blue-100/70 ring-1 ring-blue-100">
                <button
                  type="button"
                  onClick={() => router.push("/profile")}
                  className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-medium text-[#0F172A] transition hover:bg-blue-50"
                >
                  Profile
                  <span>→</span>
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/profile/caregivers")}
                  className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-medium text-[#0F172A] transition hover:bg-blue-50"
                >
                  Your care team
                  <span>→</span>
                </button>
                <button
                  type="button"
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

      <section className="mx-auto max-w-7xl px-5 py-8">
        <section className="rounded-[38px] border border-blue-100 bg-gradient-to-br from-white via-blue-50 to-emerald-50 p-7 shadow-xl shadow-blue-100/45 md:p-10">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#2563EB]">Caregiver marketplace</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-black tracking-tight md:text-5xl">Find the right caregiver for your family</h1>
          <p className="mt-4 max-w-2xl leading-7 text-[#64748B]">Compare experience, services, prices, ratings and real CareOS reviews.</p>

          <div className="mt-7 grid gap-3 rounded-[28px] bg-white/90 p-4 lg:grid-cols-[1.5fr_1fr_0.7fr_0.7fr_0.8fr]">
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, role or city" className="rounded-2xl border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm outline-none focus:border-[#2563EB]" />
            <select value={service} onChange={(event) => setService(event.target.value)} className="rounded-2xl border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm outline-none"><option value="all">All services</option>{services.map((item) => <option key={item} value={item}>{item}</option>)}</select>
            <select value={minimumRating} onChange={(event) => setMinimumRating(Number(event.target.value))} className="rounded-2xl border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm outline-none"><option value={0}>Any rating</option><option value={4}>4+ stars</option><option value={4.5}>4.5+ stars</option></select>
            <input type="number" min="0" value={maximumRate} onChange={(event) => setMaximumRate(event.target.value)} placeholder="Max $/hr" className="rounded-2xl border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm outline-none" />
            <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="rounded-2xl border border-blue-100 bg-[#F8FAFC] px-4 py-3 text-sm outline-none"><option value="rating">Top rated</option><option value="price-low">Lowest price</option><option value="experience">Most experience</option></select>
          </div>
        </section>

        {message && <p className="mt-5 rounded-[22px] bg-blue-50 px-5 py-4 text-sm font-bold text-[#2563EB]">{message}</p>}

        <div className="mt-7 flex items-center justify-between gap-4">
          <h2 className="text-2xl font-black">{visibleProfiles.length} caregivers</h2>
          <p className="text-sm font-semibold text-[#64748B]">Profiles are managed by caregivers</p>
        </div>

        {visibleProfiles.length === 0 ? (
          <div className="mt-5 rounded-[32px] border border-dashed border-blue-200 bg-white p-12 text-center text-[#64748B]">No caregivers match these filters yet.</div>
        ) : (
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            {visibleProfiles.map((profile) => {
              const summary = ratings[profile.user_id];
              const isInTeam = teamUserIds.has(profile.user_id);
              return (
                <article key={profile.user_id} className="rounded-[34px] border border-blue-100 bg-white p-6 shadow-lg shadow-blue-100/35">
                  <div className="flex items-start gap-4">
                    {profile.photo_url ? <img src={profile.photo_url} alt={profile.display_name} className="h-20 w-20 rounded-[26px] object-cover" /> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[26px] bg-gradient-to-br from-[#2563EB] to-[#22C55E] text-2xl font-black text-white">{profile.display_name.slice(0, 1)}</div>}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-2xl font-black">{profile.display_name}</h3><p className="mt-1 font-bold text-[#2563EB]">{profile.primary_role}</p></div><p className="text-xl font-black text-[#0F172A]">{profile.hourly_rate === null ? "Contact" : `$${Number(profile.hourly_rate).toFixed(0)}/hr`}</p></div>
                      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm font-semibold text-[#64748B]"><span aria-label={summary ? `${summary.average.toFixed(1)} out of 5` : "No ratings yet"}>{[1, 2, 3, 4, 5].map((star) => <span aria-hidden="true" key={star} className={summary && star <= Math.round(summary.average) ? "text-[#2563EB]" : "text-blue-100"}>★</span>)}</span><span>{summary ? `${summary.average.toFixed(1)} (${summary.count})` : "New caregiver"}</span><span>{profile.years_experience} years experience</span></div>
                    </div>
                  </div>
                  {profile.headline && <p className="mt-5 text-lg font-black">{profile.headline}</p>}
                  {profile.bio && <p className="mt-2 line-clamp-3 text-sm leading-6 text-[#64748B]">{profile.bio}</p>}
                  <div className="mt-4 flex flex-wrap gap-2">{profile.services.map((item) => <span key={item} className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-[#2563EB]">{item}</span>)}</div>
                  <div className="mt-4 grid gap-2 text-sm font-semibold text-[#64748B] sm:grid-cols-2"><p>📍 {[profile.city, profile.state].filter(Boolean).join(", ") || "Location flexible"}</p><p>◷ {profile.availability_text || "Contact for availability"}</p></div>
                  {summary?.reviews.length ? <div className="mt-5 space-y-2 border-t border-blue-100 pt-4">{summary.reviews.map((review) => <p key={review.created_at} className="rounded-2xl bg-[#F8FAFC] p-3 text-sm italic leading-6 text-[#64748B]">“{review.review_text}”</p>)}</div> : null}
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button disabled={isInTeam || addingId === profile.user_id} onClick={() => addToTeam(profile)} className={`rounded-full px-5 py-3 text-sm font-bold ${isInTeam ? "bg-emerald-50 text-[#16A34A]" : "bg-[#2563EB] text-white"}`}>{isInTeam ? "Added to care team" : addingId === profile.user_id ? "Adding..." : "Add to care team"}</button>
                    {isInTeam && <button onClick={() => router.push("/schedule")} className="rounded-full bg-white px-5 py-3 text-sm font-bold text-[#2563EB] ring-1 ring-blue-100">Schedule care</button>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
