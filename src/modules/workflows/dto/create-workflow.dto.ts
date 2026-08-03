import { IsObject, IsString, MinLength } from 'class-validator';

export class CreateWorkflowDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsObject()
  graphJson: Record<string, unknown>;
}
