export type CaregiverStatus = "active" | "inactive";

export type Caregiver = {
  id: string;
  family_id: string;
  full_name: string;
  role: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  photo_path: string | null;
  marketplace_photo_url: string | null;
  auth_user_id: string | null;
  status: CaregiverStatus;
  created_at: string;
  updated_at: string;
};

export const caregiverSelect =
  "id, family_id, full_name, role, phone, email, notes, photo_path, marketplace_photo_url, auth_user_id, status, created_at, updated_at";

export const caregiverRoleOptions = [
  "Nanny",
  "Babysitter",
  "Pet Sitter",
  "Dog Walker",
  "Elder Caregiver",
  "Home Caregiver",
  "Family Helper",
  "Caregiver",
] as const;

export function getActiveCaregivers(caregivers: Caregiver[]) {
  return caregivers.filter((caregiver) => caregiver.status === "active");
}

export function getCaregiverById(caregivers: Caregiver[], caregiverId: string) {
  return caregivers.find((caregiver) => caregiver.id === caregiverId) || null;
}
