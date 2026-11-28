import type { PersistenceErrorPolicy } from '../../../../../platform/database/prisma-error.mapper.js';

export const CREATE_USER_ERROR_POLICY: PersistenceErrorPolicy = {
  uniqueConstraints: [
    {
      patterns: ['uq_users_email', 'email'],
      code: 'EMAIL_ALREADY_EXISTS',
      message: 'An account with this email already exists.',
      field: 'email',
    },
    {
      patterns: ['uq_users_user_name', 'user_name'],
      code: 'USERNAME_ALREADY_EXISTS',
      message: 'This username is already taken.',
      field: 'user_name',
    },
    {
      patterns: ['uq_landlords_registration_no', 'registration_no'],
      code: 'REGISTRATION_NO_ALREADY_EXISTS',
      message: 'A landlord with this registration number already exists.',
      field: 'registration_no',
    },
  ],
  fallbackUnique: {
    code: 'ACCOUNT_ALREADY_EXISTS',
    message: 'An account with these details already exists.',
  },
  checkViolation: {
    code: 'USER_CONSTRAINT_VIOLATION',
    message: 'User registration data violates database constraints.',
  },
};

export const VERIFY_EMAIL_ERROR_POLICY: PersistenceErrorPolicy = {
  notFound: {
    code: 'INVALID_OR_EXPIRED_OTP',
    message: 'The provided OTP is invalid or has expired.',
    unauthorized: true,
  },
  checkViolation: {
    code: 'VERIFICATION_CONSTRAINT_VIOLATION',
    message: 'Email verification violates database constraints.',
  },
};

export const SESSION_ERROR_POLICY: PersistenceErrorPolicy = {
  fallbackUnique: {
    code: 'SESSION_CONFLICT',
    message: 'Session token already exists.',
  },
  foreignKey: {
    code: 'USER_NOT_FOUND',
    message: 'User account not found.',
  },
  checkViolation: {
    code: 'SESSION_CONSTRAINT_VIOLATION',
    message: 'Session data violates database constraints.',
  },
};

export const REISSUE_TOKEN_ERROR_POLICY: PersistenceErrorPolicy = {
  foreignKey: {
    code: 'USER_NOT_FOUND',
    message: 'User account not found.',
  },
  checkViolation: {
    code: 'VERIFICATION_CONSTRAINT_VIOLATION',
    message: 'Verification token violates database constraints.',
  },
};

export const RESET_PASSWORD_ERROR_POLICY: PersistenceErrorPolicy = {
  notFound: {
    code: 'INVALID_OR_EXPIRED_RESET_TOKEN',
    message: 'The password reset token is invalid or has expired.',
    unauthorized: true,
  },
  checkViolation: {
    code: 'VERIFICATION_CONSTRAINT_VIOLATION',
    message: 'Password reset violates database constraints.',
  },
};
