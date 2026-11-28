import { Inject, Injectable } from '@nestjs/common';
import type {
  account_status,
  user_role_type,
} from '../../../../generated/prisma/enums.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';

export interface CreateRegisteredUserInput {
  readonly userName: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly verificationTokenId: string;
  readonly verificationCodeHash: string;
  readonly verificationExpiresAt: Date;
}

export interface CreatedRegisteredUserRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
  readonly created_at: Date;
}

@Injectable()
export class AuthenticationRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createRegisteredUser(
    input: CreateRegisteredUserInput,
  ): Promise<CreatedRegisteredUserRecord> {
    try {
      return await this.prisma.users.create({
        data: {
          user_name: input.userName,
          email: input.email,
          role_type: 'standard',
          account_status: 'pending_verification',
          user_credentials: {
            create: {
              password_hash: input.passwordHash,
            },
          },
          verification_tokens: {
            create: {
              token_id: input.verificationTokenId,
              target_email: input.email,
              purpose: 'account_email',
              code_hash: input.verificationCodeHash,
              expires_at: input.verificationExpiresAt,
            },
          },
        },
        select: {
          user_id: true,
          user_name: true,
          email: true,
          role_type: true,
          account_status: true,
          created_at: true,
        },
      });
    } catch (error: unknown) {
      mapCreateUserPersistenceError(error);
    }
  }
}

interface DriverAdapterCause {
  readonly code?: string;
  readonly constraint?: string;
  readonly detail?: string;
  readonly originalCode?: string;
  readonly originalMessage?: string;
}

interface PersistenceErrorShape {
  readonly code?: string;
  readonly message?: string;
  readonly meta?: {
    readonly target?: unknown;
    readonly code?: string;
    readonly driverAdapterError?: {
      readonly cause?: DriverAdapterCause;
    };
  };
}

function mapCreateUserPersistenceError(error: unknown): never {
  if (typeof error !== 'object' || error === null) {
    throw error;
  }

  const err = error as PersistenceErrorShape;
  const driverCause = err.meta?.driverAdapterError?.cause;
  const pgCode =
    driverCause?.originalCode ?? driverCause?.code ?? err.meta?.code;

  if (err.code === 'P2002' || pgCode === '23505') {
    const contextText = [
      stringifyUnknown(err.meta?.target),
      driverCause?.constraint ?? '',
      driverCause?.detail ?? '',
      driverCause?.originalMessage ?? '',
      err.message ?? '',
    ]
      .join(' ')
      .toLowerCase();

    if (
      contextText.includes('uq_users_email') ||
      contextText.includes('email')
    ) {
      throw DomainError.conflict(
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
        { field: 'email' },
      );
    }

    if (
      contextText.includes('uq_users_user_name') ||
      contextText.includes('user_name')
    ) {
      throw DomainError.conflict(
        'USERNAME_ALREADY_EXISTS',
        'This username is already taken.',
        { field: 'user_name' },
      );
    }

    throw DomainError.conflict(
      'ACCOUNT_ALREADY_EXISTS',
      'An account with these details already exists.',
    );
  }

  if (pgCode === '23514') {
    throw DomainError.validation(
      'USER_CONSTRAINT_VIOLATION',
      'User registration data violates database constraints.',
    );
  }

  throw error;
}

function stringifyUnknown(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String).join(',');
  return '';
}
