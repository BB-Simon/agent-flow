import { IsObject, IsString, IsUrl, Matches, MinLength } from 'class-validator';

export class CreateCustomToolDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{1,64}$/, {
    message:
      'name must be 1-64 characters of letters, numbers, underscore, or hyphen',
  })
  name: string;

  @IsString()
  @MinLength(1)
  description: string;

  @IsObject()
  parameters: Record<string, unknown>;

  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  webhookUrl: string;
}
