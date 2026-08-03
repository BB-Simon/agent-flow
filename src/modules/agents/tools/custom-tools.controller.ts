import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { requireTeamId } from '../../../common/utils/team.util';
import { JwtPayload } from '../../auth/auth.constants';
import { CustomToolsService } from './custom-tools.service';
import { CreateCustomToolDto } from './dto/create-custom-tool.dto';
import { UpdateCustomToolDto } from './dto/update-custom-tool.dto';

@Controller('tools')
@UseGuards(JwtAuthGuard)
export class CustomToolsController {
  constructor(private readonly customToolsService: CustomToolsService) {}

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateCustomToolDto) {
    return this.customToolsService.create(requireTeamId(user), dto);
  }

  @Get()
  findAll(@CurrentUser() user: JwtPayload) {
    return this.customToolsService.findAll(requireTeamId(user));
  }

  @Get(':id')
  findOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.customToolsService.findOne(requireTeamId(user), id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateCustomToolDto,
  ) {
    return this.customToolsService.update(requireTeamId(user), id, dto);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    await this.customToolsService.remove(requireTeamId(user), id);
  }
}
