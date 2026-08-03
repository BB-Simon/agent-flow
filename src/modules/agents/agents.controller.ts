import { Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AgentsService } from './agents.service';
import { TestRunDto } from './dto/test-run.dto';

@Controller('agents')
@UseGuards(JwtAuthGuard)
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  /**
   * Streams a single agent call over SSE for manual/integration testing.
   * The full graph execution engine (Prompt 6) will drive this same
   * AgentsService from a BullMQ worker instead of an HTTP handler.
   */
  @Post('test-run')
  async testRun(@Body() dto: TestRunDto, @Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    try {
      const result = await this.agentsService.streamCompletion(
        {
          systemPrompt: dto.systemPrompt,
          model: dto.model,
          temperature: dto.temperature,
        },
        dto.messages,
        (token) => {
          res.write(`event: token\ndata: ${JSON.stringify({ token })}\n\n`);
        },
      );
      res.write(
        `event: done\ndata: ${JSON.stringify({ content: result.content, usage: result.usage })}\n\n`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      res.write(`event: error\ndata: ${JSON.stringify({ message })}\n\n`);
    } finally {
      res.end();
    }
  }
}
