import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthenticationService } from './authentication.service.js';
import {
  REFRESH_TOKEN_COOKIE_NAME,
  SESSION_ID_COOKIE_NAME,
} from './domain/auth-crypto.js';
import { RegisterDto, RegisterResponseDto } from './dto/register.dto.js';
import {
  ResendOtpDto,
  VerifyEmailDto,
  VerifyEmailResponseDto,
} from './dto/verify.dto.js';

@ApiTags('Identity - Authentication')
@Controller('auth')
export class AuthenticationController {
  constructor(
    @Inject(AuthenticationService)
    private readonly service: AuthenticationService,
  ) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Register a new standard user with email and password',
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: RegisterResponseDto,
    description: 'User registered; email verification pending',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Email or username already exists',
  })
  async register(@Body() dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.service.register(dto);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify a user email with the OTP sent to their email',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: VerifyEmailResponseDto,
    description:
      'Email verified; user authenticated with HttpOnly session_id and refresh_token cookies',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid or expired OTP',
  })
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<VerifyEmailResponseDto> {
    const result = await this.service.verifyEmail(dto);

    res.cookie(
      SESSION_ID_COOKIE_NAME,
      result.session.sessionId,
      result.session.cookieOptions,
    );
    res.cookie(
      REFRESH_TOKEN_COOKIE_NAME,
      result.session.refreshToken,
      result.session.cookieOptions,
    );

    return result.response;
  }

  @Post('resend-otp')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Invalidate previous verification OTPs and send a new OTP to the user email',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'New verification OTP sent',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'No account found with this email',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Account is already verified or not awaiting verification',
  })
  async resendOtp(@Body() dto: ResendOtpDto): Promise<void> {
    await this.service.resendOtp(dto);
  }
}
