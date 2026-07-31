import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

export type AccountType = "client" | "caregiver";

export type AccountProfile = {
  user_id: string;
  account_type: AccountType;
  display_name: string;
  phone: string | null;
  avatar_url: string | null;
  onboarding_completed: boolean;
};

export async function getAccountProfile(userId: string) {
  const { data, error } = await supabase
    .from("account_profiles")
    .select("user_id, account_type, display_name, phone, avatar_url, onboarding_completed")
    .eq("user_id", userId)
    .maybeSingle();

  return {
    profile: (data || null) as AccountProfile | null,
    error,
  };
}

export async function ensureAccountProfile(user: User): Promise<AccountProfile | null> {
  const current = await getAccountProfile(user.id);
  if (current.profile) return current.profile;

  const metadataType = user.user_metadata?.account_type;
  const accountType: AccountType = metadataType === "caregiver" ? "caregiver" : "client";
  const displayName =
    (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name.trim()) ||
    user.email?.split("@")[0] ||
    "CareOS User";

  const { data } = await supabase
    .from("account_profiles")
    .insert({
      user_id: user.id,
      account_type: accountType,
      display_name: displayName,
      phone:
        typeof user.user_metadata?.phone === "string"
          ? user.user_metadata.phone.trim() || null
          : null,
      avatar_url:
        typeof user.user_metadata?.avatar_url === "string"
          ? user.user_metadata.avatar_url.trim() || null
          : null,
    })
    .select("user_id, account_type, display_name, phone, avatar_url, onboarding_completed")
    .maybeSingle();

  return (data || null) as AccountProfile | null;
}

export function getAccountHome(accountType: AccountType) {
  return accountType === "caregiver" ? "/caregiver" : "/dashboard";
}

export async function routeUserHome(user: User) {
  const profile = await ensureAccountProfile(user);

  if (profile?.account_type === "caregiver") {
    await supabase.rpc("claim_caregiver_account");
  }

  return getAccountHome(profile?.account_type || "client");
}
