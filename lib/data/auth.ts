import { createClient } from "@/lib/supabase/server";
import type { Profile, Role } from "@/lib/types";

export type CurrentUserContext = {
  user: {
    id: string;
    email: string;
  } | null;
  profile: Profile | null;
  role: Role;
  isAuthenticated: boolean;
};

export async function getCurrentUserContext(): Promise<CurrentUserContext> {
  const supabase = await createClient();

  if (!supabase) {
    // Demo unauthenticated fallback for offline setup evaluation
    return {
      user: null,
      profile: null,
      role: "viewer",
      isAuthenticated: false,
    };
  }

  try {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return {
        user: null,
        profile: null,
        role: "viewer",
        isAuthenticated: false,
      };
    }

    // Fetch verified profile directly from database
    const { data: profileData, error: profileError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();

    if (profileError || !profileData) {
      return {
        user: { id: user.id, email: user.email ?? "" },
        profile: null,
        role: "viewer",
        isAuthenticated: true,
      };
    }

    const profile: Profile = {
      id: profileData.id,
      email: profileData.email,
      fullName: profileData.full_name,
      role: profileData.role as Role,
      teamMemberId: profileData.team_member_id,
      createdAt: profileData.created_at,
      updatedAt: profileData.updated_at,
    };

    return {
      user: { id: user.id, email: user.email ?? "" },
      profile,
      role: profile.role,
      isAuthenticated: true,
    };
  } catch {
    return {
      user: null,
      profile: null,
      role: "viewer",
      isAuthenticated: false,
    };
  }
}
