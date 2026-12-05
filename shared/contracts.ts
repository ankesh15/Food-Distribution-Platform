import type statuses from "./donation-statuses.json";

export type DonationStatus = keyof typeof statuses;
export type AccountRole = "donor" | "recipient" | "volunteer" | "admin";

export interface Account {
  _id: string;
  email?: string;
  username?: string;
  role: AccountRole;
  isVerified: boolean;
  profile: {
    firstName: string;
    lastName: string;
    phone?: string;
    organization?: string;
    address?: string;
    location?: { type: "Point"; coordinates: [number, number] };
  };
  preferences?: {
    emailNotifications: boolean;
    smsNotifications: boolean;
    maxDistance: number;
    shareNearby: boolean;
    nearbyDonationAlerts?: boolean;
  };
}

export interface SessionResponse {
  sessionId: string;
  accessToken: string;
  user: Account;
}

export interface DeviceSession {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

export interface DeviceSessionsResponse {
  sessions: DeviceSession[];
}

export interface ApiErrorResponse {
  message?: string;
  errors?: { msg?: string; path?: string }[];
}

export interface DonationWindow {
  status: DonationStatus;
  expiryDate?: Date | null;
  pickupWindow?: { endTime?: Date | null } | null;
}
