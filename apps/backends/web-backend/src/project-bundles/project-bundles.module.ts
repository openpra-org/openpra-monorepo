import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { ProjectsModule } from "../projects/projects.module";
import { WorkbooksModule } from "../workbooks/workbooks.module";
import { RcConsequenceRunRecord, RcConsequenceRunSchema } from "../rc-workbooks/rc-consequence-run.schema";
import { ProjectBundlesController } from "./project-bundles.controller";
import { ProjectBundleExportService } from "./project-bundle-export.service";
import { ProjectBundleImportService } from "./project-bundle-import.service";

@Module({
  imports: [
    MongooseModule.forFeature([{ name: RcConsequenceRunRecord.name, schema: RcConsequenceRunSchema }]),
    ProjectsModule,
    WorkbooksModule,
  ],
  controllers: [ProjectBundlesController],
  providers: [ProjectBundleExportService, ProjectBundleImportService],
})
export class ProjectBundlesModule {}
