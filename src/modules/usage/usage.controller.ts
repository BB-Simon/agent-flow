import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { requireTeamId } from '../../common/utils/team.util';
import { JwtPayload } from '../auth/auth.constants';
import { UsageService } from './usage.service';

@Controller('usage')
@UseGuards(JwtAuthGuard)
export class UsageController {
  constructor(private readonly usageService: UsageService) {}

  @Get('current')
  getCurrentUsage(@CurrentUser() user: JwtPayload) {
    return this.usageService.getCurrentUsage(requireTeamId(user));
  }
}
