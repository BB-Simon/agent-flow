import { IsEmail, IsEnum, IsOptional } from 'class-validator';
import { Role } from '../../../../generated/prisma/enums';

export class InviteMemberDto {
  @IsEmail()
  email: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}
