import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { MinioService } from "../../shared";
import { PraxisJobsService } from "../services/praxis-jobs.service";
import { OpenRcJobsService } from "../services/openrc-jobs.service";

export interface PraetorHealth {
  minio: boolean;
  rabbitmq: boolean;
}

@ApiTags("Health")
@Controller()
export class HealthController {
  constructor(
    private readonly minio: MinioService,
    private readonly praxisJobs: PraxisJobsService,
    private readonly openRcJobs: OpenRcJobsService,
  ) {}

  @Get("health")
  public async health(): Promise<PraetorHealth> {
    const [minio, praxisQueue, openRcQueue] = await Promise.all([this.minio.isHealthy(), this.praxisJobs.isHealthy(), this.openRcJobs.isHealthy()]);
    const health: PraetorHealth = { minio, rabbitmq: praxisQueue && openRcQueue };
    if (!health.minio || !health.rabbitmq) throw new ServiceUnavailableException(health);
    return health;
  }
}
