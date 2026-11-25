import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ImageModule } from 'primeng/image';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from 'src/app/services/auth.service';
import { ProjectTechnicalService } from 'src/app/services/project-technical.service';
import { UtilsService } from 'src/app/services/utils.service';
import { environment } from 'src/environments/environment.development';

export interface SupportTechnician {
  id_user: string;
  user?: string | null;
  fullname?: string | null;
}

export interface SupportRecord {
  /** technical_record (flujo anterior) o register_technical (registro de campo de la app). */
  source?: 'technical_record' | 'register_technical';
  id_record: number | null;
  id_management_technical?: number | null;
  code_management?: string | null;
  resume?: string | null;
  vehicle?: string | null;
  status?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  images?: string[];
}

/**
 * Contenido de la fila expandida de un Soporte / Asistencia: personal técnico
 * (assigned_technicians) y registros técnicos (record_technical), con la misma
 * tabla y acciones que Proyectos técnicos (ver detalle, PDF y eliminar). El PDF y
 * el borrado usan technical-control-api, igual que los registros de un proyecto.
 */
@Component({
  selector: 'app-support-records',
  standalone: true,
  imports: [CommonModule, ButtonModule, DialogModule, ImageModule, TableModule, TagModule, TooltipModule],
  templateUrl: './support-records.component.html',
  styleUrls: ['./support-records.component.sass']
})
export class SupportRecordsComponent {
  readonly utilsService = inject(UtilsService);
  private readonly authService = inject(AuthService);
  private readonly projectTechnicalService = inject(ProjectTechnicalService);
  private readonly router = inject(Router);

  readonly imagesBaseUrl = environment.apiTicket;

  /** Los registros de campo (/register-technical) no tienen PDF ni borrado en technical-control-api. */
  isFieldRecord(record: SupportRecord | null | undefined): boolean {
    return record?.source === 'register_technical';
  }

  recordNumber(record: SupportRecord | null | undefined): string | number {
    return (this.isFieldRecord(record) ? record?.code_management : record?.id_record) ?? 'N/A';
  }

  /** technical_record trae rutas con "/" inicial; inspection_documents, sin ella. */
  imageUrl(path: string): string {
    return this.imagesBaseUrl + (path.startsWith('/') ? path : `/${path}`);
  }
  readonly canDelete = computed(() =>
    !!this.authService.user_permissions_signal()?.includes('ELIMINAR_REGISTRO_TECNICO')
  );

  @Input() technicians: SupportTechnician[] | null | undefined = [];
  @Input() records: SupportRecord[] | null | undefined = [];
  /** Soporte / Asistencia al que pertenecen los registros (código, cliente, ubicación). */
  @Input() inspection: any;
  /** Se emite al eliminar un registro para que la página vuelva a consultar. */
  @Output() recordDeleted = new EventEmitter<number>();

  /** Mismas reglas que /register-technical: se edita mientras el caso no esté aprobado y siga en Técnica. */
  get canEditRecords(): boolean {
    const area = this.inspection?.management_area;
    return this.inspection?.approve_support !== true && (area == null || area === 'Técnica');
  }

  editRecord(record: SupportRecord): void {
    this.router.navigate([
      '/editar-registro-tecnico',
      this.inspection?.id_inspection,
      record.id_management_technical,
    ]);
  }

  selectedRecord: SupportRecord | null = null;
  showDetail = false;
  showDelete = false;
  isWorking = false;

  viewDetails(record: SupportRecord): void {
    this.selectedRecord = record;
    this.showDetail = true;
  }

  closeDetail(): void {
    this.showDetail = false;
    this.selectedRecord = null;
  }

  generatePdf(record: SupportRecord): void {
    if (record.id_record == null) {
      return;
    }
    this.isWorking = true;
    this.projectTechnicalService.generateTechnicalRecordPdf(record.id_record).subscribe({
      next: (response: any) => {
        this.isWorking = false;
        this.utilsService.downloadFile(response, 'reporte_pdf');
      },
      error: () => {
        this.isWorking = false;
        this.utilsService.onError('Error al generar el archivo');
      }
    });
  }

  confirmDelete(record: SupportRecord): void {
    this.selectedRecord = record;
    this.showDelete = true;
  }

  deleteRecord(): void {
    const record = this.selectedRecord;
    if (!record || record.id_record == null) {
      return;
    }
    this.isWorking = true;
    this.projectTechnicalService.deleteTechnicalRecord(record.id_record).subscribe({
      next: () => {
        this.isWorking = false;
        this.showDelete = false;
        this.selectedRecord = null;
        this.utilsService.onSuccess('Registro eliminado');
        this.recordDeleted.emit(record.id_record ?? undefined);
      },
      error: () => {
        this.isWorking = false;
        this.showDelete = false;
        this.utilsService.onError('Error al eliminar el registro');
      }
    });
  }
}
