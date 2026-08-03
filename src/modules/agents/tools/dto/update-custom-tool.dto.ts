import {
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MinLength,
} from 'class-validator';

export class UpdateCustomToolDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{1,64}$/, {
    message:
      'name must be 1-64 characters of letters, numbers, underscore, or hyphen',
  })
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  description?: string;

  @IsOptional()
  @IsObject()
  parameters?: Record<string, unknown>;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  webhookUrl?: string;
}
