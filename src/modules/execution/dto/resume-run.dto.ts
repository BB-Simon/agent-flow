import { IsIn, IsOptional, IsString } from 'class-validator';

export class ResumeRunDto {
  @IsIn(['approve', 'edit', 'reject'])
  decision: 'approve' | 'edit' | 'reject';

  @IsOptional()
  @IsString()
  editedContent?: string;
}
