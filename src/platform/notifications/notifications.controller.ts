import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ListNotificationsQueryDto,
  ListNotificationsResponseDto,
  MarkAllReadResponseDto,
  NotificationIdParamDto,
  NotificationItemResponseDto,
  RealtimeTokenResponseDto,
  UnreadCountResponseDto,
} from './dto/notifications.dto.js';
import {
  NotificationActor,
  type NotificationActorUser,
} from './notifications.decorators.js';
import { NotificationsService } from './notifications.service.js';

/** In-app notifications endpoints and Ably realtime token minting. */
@ApiTags('Notifications')
@ApiBearerAuth('JWT-auth')
@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService)
    private readonly service: NotificationsService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List notifications for the authenticated user (keyset paginated)',
  })
  @ApiResponse({ status: 200, type: ListNotificationsResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid query parameters' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  listNotifications(
    @NotificationActor() actor: NotificationActorUser,
    @Query() query: ListNotificationsQueryDto,
  ): Promise<ListNotificationsResponseDto> {
    return this.service.listNotifications(actor, query);
  }

  @Get('unread-count')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get the unread notification count for the authenticated user',
  })
  @ApiResponse({ status: 200, type: UnreadCountResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  getUnreadCount(
    @NotificationActor() actor: NotificationActorUser,
  ): Promise<UnreadCountResponseDto> {
    return this.service.getUnreadCount(actor);
  }

  @Post('realtime-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Mint a subscribe-only Ably TokenRequest scoped to the caller channel',
  })
  @ApiResponse({ status: 200, type: RealtimeTokenResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 503,
    description: 'Realtime broker (ABLY_API_KEY) is not configured',
  })
  createRealtimeToken(
    @NotificationActor() actor: NotificationActorUser,
  ): Promise<RealtimeTokenResponseDto> {
    return this.service.createRealtimeToken(actor);
  }

  @Patch('read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mark all unread notifications as read for the authenticated user',
  })
  @ApiResponse({ status: 200, type: MarkAllReadResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  markAllRead(
    @NotificationActor() actor: NotificationActorUser,
  ): Promise<MarkAllReadResponseDto> {
    return this.service.markAllRead(actor);
  }

  @Patch(':id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mark a single notification as read (idempotent)',
  })
  @ApiParam({ name: 'id', description: 'Notification ID', type: String })
  @ApiResponse({ status: 200, type: NotificationItemResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid notification ID' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Notification not found' })
  markRead(
    @NotificationActor() actor: NotificationActorUser,
    @Param() params: NotificationIdParamDto,
  ): Promise<NotificationItemResponseDto> {
    return this.service.markRead(actor, params.id);
  }
}
