import { RcPublishedExampleService } from "./rc-published-example.service";
import { RcCaseRecordsService } from "./rc-case-records.service";
import { RcCaseRecordsController } from "./rc-case-records.controller";
import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { ProjectsModule } from "../projects/projects.module";
import { ExampleWorkbooksModule } from "../example-workbooks/example-workbooks.module";
import { WorkbooksModule } from "../workbooks/workbooks.module";
import { RcWorkbook, RcWorkbookSchema } from "./rc-workbook.schema";
import { RcWorkbookFile, RcWorkbookFileSchema } from "./rc-workbook-document.schema";
import { RcWorkbooksController } from "./rc-workbooks.controller";
import { RcWorkbooksService } from "./rc-workbooks.service";
import { RcMefAdapter } from "./rc-mef-adapter";
import { RcDocumentsController } from "./rc-documents.controller";
import { RcDocumentsService } from "./rc-documents.service";
import { RcSourceTermService } from "./rc-source-term.service";
import { RcSourceTermController } from "./rc-source-term.controller";
import { RcSiteReceptorsController } from "./rc-site-receptors.controller";
import { RcSiteReceptorsService } from "./rc-site-receptors.service";
import { RcWeatherController } from "./rc-weather.controller";
import { RcWeatherService } from "./rc-weather.service";
import { RcTransportController } from "./rc-transport.controller";
import { RcTransportService } from "./rc-transport.service";
import { PraetorConsequenceClient } from "./praetor-consequence.client";
import { RcConsequenceRunRecord, RcConsequenceRunSchema } from "./rc-consequence-run.schema";
import { RcConsequenceRunsController } from "./rc-consequence-runs.controller";
import { RcConsequenceRunsService } from "./rc-consequence-runs.service";
import { RcLinkedSourcesService } from "./rc-linked-sources.service";

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RcWorkbook.name, schema: RcWorkbookSchema },
      { name: RcWorkbookFile.name, schema: RcWorkbookFileSchema },
      { name: RcConsequenceRunRecord.name, schema: RcConsequenceRunSchema },
    ]),
    ProjectsModule,
    ExampleWorkbooksModule,
    WorkbooksModule,
  ],
  controllers: [RcCaseRecordsController, RcConsequenceRunsController, RcWorkbooksController, RcDocumentsController, RcSourceTermController, RcSiteReceptorsController, RcWeatherController, RcTransportController],
  providers: [RcLinkedSourcesService, RcPublishedExampleService, RcCaseRecordsService, RcWorkbooksService, RcMefAdapter, RcDocumentsService, RcSourceTermService, RcSiteReceptorsService, RcWeatherService, RcTransportService, PraetorConsequenceClient, RcConsequenceRunsService],
  exports: [RcWorkbooksService, RcDocumentsService, PraetorConsequenceClient],
})
export class RcWorkbooksModule {}
