// OURS (2026-12-27): our iPhone and Android apps, under /ours/phone. They use
// the calendar's own routes for everything else (ours/docs/phone-apps.md).
import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { PhoneDto, PhoneTokenDto } from '@gitroom/nestjs-libraries/ours/phone/dtos/phone.dto';
import { PhoneService } from '@gitroom/nestjs-libraries/ours/phone/phone.service';

@ApiTags('Phone apps')
@Controller('/ours/phone')
export class PhoneController {
  constructor(private _phoneService: PhoneService) {}

  @Get('/')
  getOverview() {
    return this._phoneService.overview();
  }

  @Post('/notifications')
  @HttpCode(200)
  savePhone(@GetUserFromRequest() user: User, @Body() body: PhoneDto) {
    return this._phoneService.savePhone(user.id, body);
  }

  @Post('/notifications/stop')
  @HttpCode(200)
  removePhone(@GetUserFromRequest() user: User, @Body() body: PhoneTokenDto) {
    return this._phoneService.removePhone(user.id, body.token);
  }
}
