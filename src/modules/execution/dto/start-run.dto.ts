import { IsOptional, IsString } from 'class-validator';

export class StartRunDto {
  @IsOptional()
  @IsString()
  input?: string;
}
