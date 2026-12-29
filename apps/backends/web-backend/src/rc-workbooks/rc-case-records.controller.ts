import { Controller, Get, HttpCode, Param, Post, Req, UseGuards } from "@nestjs/common";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { RcCaseRecordsService } from "./rc-case-records.service";

function actorOf(request: AuthenticatedRequest): { username: string } {
  return { username: request.user?.username ?? "" };
}

@Controller("rc-workbooks/:id/case-records")
@UseGuards(JwtAuthGuard)
class RcCaseRecordsController {
  constructor(private readonly cases: RcCaseRecordsService) {}

  @Post("results/:resultId/remove")
  @HttpCode(200)
  removeResult(@Param("id") id: string, @Param("resultId") resultId: string, @Req() request: AuthenticatedRequest) {
    return this.cases.removeResult(id, resultId, actorOf(request));
  }

  @Get("results/:resultId/output")
  output(@Param("id") id: string, @Param("resultId") resultId: string, @Req() request: AuthenticatedRequest) {
    return this.cases.output(id, resultId, actorOf(request));
  }
}

export { RcCaseRecordsController };
