import { IsObject, IsOptional, IsString, MinLength } from 'class-validator';

export class UpdateWorkflowDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsObject()
  graphJson?: Record<string, unknown>;
}
