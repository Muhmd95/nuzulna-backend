import {
  account_status,
  auth_provider,
  gender_type,
  landlord_owner_type,
  languages,
  moderation_scope_type,
  staff_status,
  user_role_type,
  verification_purpose,
} from '../../../../../generated/prisma/enums.js';

export const AccountStatus = {
  PENDING_VERIFICATION: account_status.pending_verification,
  INCOMPLETE_PROFILE: account_status.incomplete_profile,
  ACTIVE: account_status.active,
  SUSPENDED: account_status.suspended,
  DEACTIVATED: account_status.deactivated,
} as const;
export type AccountStatus = (typeof AccountStatus)[keyof typeof AccountStatus];

export const UserRoleType = {
  STANDARD: user_role_type.standard,
  STUDENT: user_role_type.student,
  LANDLORD: user_role_type.landlord,
  STAFF: user_role_type.staff,
  MODERATOR: user_role_type.moderator,
  ADMIN: user_role_type.admin,
} as const;
export type UserRoleType = (typeof UserRoleType)[keyof typeof UserRoleType];

export const VerificationPurpose = {
  ACCOUNT_EMAIL: verification_purpose.account_email,
  STUDENT_UNIVERSITY_EMAIL: verification_purpose.student_university_email,
  PASSWORD_RESET: verification_purpose.password_reset,
} as const;
export type VerificationPurpose =
  (typeof VerificationPurpose)[keyof typeof VerificationPurpose];

export const AuthProvider = {
  GOOGLE: auth_provider.google,
  FACEBOOK: auth_provider.facebook,
  APPLE: auth_provider.apple,
  EMAIL: auth_provider.email,
} as const;
export type AuthProvider = (typeof AuthProvider)[keyof typeof AuthProvider];

export const GenderType = {
  MALE: gender_type.male,
  FEMALE: gender_type.female,
} as const;
export type GenderType = (typeof GenderType)[keyof typeof GenderType];

export const LandlordOwnerType = {
  INDIVIDUAL: landlord_owner_type.individual,
  AGENCY: landlord_owner_type.agency,
} as const;
export type LandlordOwnerType =
  (typeof LandlordOwnerType)[keyof typeof LandlordOwnerType];

export const StaffStatus = {
  ACTIVE: staff_status.active,
  ON_LEAVE: staff_status.on_leave,
  INACTIVE: staff_status.inactive,
} as const;
export type StaffStatus = (typeof StaffStatus)[keyof typeof StaffStatus];

export const ModerationScopeType = {
  ALL: moderation_scope_type.all,
  VERIFICATIONS: moderation_scope_type.verifications,
  VIEWINGS: moderation_scope_type.viewings,
  APPLICATIONS: moderation_scope_type.applications,
  EXTENSIONS: moderation_scope_type.extensions,
  MAINTENANCE: moderation_scope_type.maintenance,
  REVIEWS: moderation_scope_type.reviews,
} as const;
export type ModerationScopeType =
  (typeof ModerationScopeType)[keyof typeof ModerationScopeType];

export const Language = {
  ENGLISH: languages.english,
  ARABIC: languages.arabic,
} as const;
export type Language = (typeof Language)[keyof typeof Language];
