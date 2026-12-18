import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { DropdownModule } from 'primeng/dropdown';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { SidebarModule } from 'primeng/sidebar';
import { TooltipModule } from 'primeng/tooltip';
import {
    CLOSURE_CHECKS, ClosureCheck, LinkedRecordType, WorkItem, WorkItemDetail, WorkItemEvent, WorkItemEventType,
    WorkItemStatus,
} from 'src/app/models/work-item';
import { GlpiService } from 'src/app/services/glpi.service';
import { UtilsService } from 'src/app/services/utils.service';
import { WorkItemService } from 'src/app/services/work-item.service';
import { WorkItemUiService } from '../work-item-ui.service';
import { AuthService } from 'src/app/services/auth.service';

const EVENT_ICONS: Record<WorkItemEventType, string> = {
    created: 'pi pi-plus',
    edited: 'pi pi-pencil',
    status: 'pi pi-arrow-right-arrow-left',
    area: 'pi pi-users',
    assignee: 'pi pi-user',
    follow_up: 'pi pi-comment',
    comment: 'pi pi-comments',
    checklist: 'pi pi-check-square',
    linked: 'pi pi-link',
    unlinked: 'pi pi-times-circle',
    deleted: 'pi pi-trash',
};

const EVENT_LABELS: Record<WorkItemEventType, string> = {
    created: 'Creó el trabajo',
    edited: 'Editó los datos del trabajo',
    status: 'Cambió el estado',
    area: 'Cambió el área',
    assignee: 'Cambió el responsable',
    follow_up: 'Actualizó el seguimiento',
    comment: 'Comentó',
    checklist: 'Actualizó el cierre',
    linked: 'Vinculó un caso',
    unlinked: 'Desvinculó un caso',
    deleted: 'Eliminó el trabajo',
};

const RECORD_ICONS: Record<LinkedRecordType, string> = {
    'Inspección': 'pi pi-search',
    'Soporte': 'pi pi-wrench',
    'Asistencia': 'pi pi-headphones',
};

@Component({
    selector: 'app-work-item-detail',
    standalone: true,
    imports: [
        CommonModule, FormsModule, ButtonModule, CheckboxModule, DialogModule, DropdownModule, InputTextModule,
        InputTextareaModule, SidebarModule, TooltipModule,
    ],
    templateUrl: './work-item-detail.component.html',
    styleUrls: ['./work-item-detail.component.sass'],
})
export class WorkItemDetailComponent {
    readonly service = inject(WorkItemService);
    readonly ui = inject(WorkItemUiService);
    private readonly utilsService = inject(UtilsService);
    private readonly glpiService = inject(GlpiService);
    private readonly router = inject(Router);
    public readonly authService = inject(AuthService);

    @Input() visible = false;
    @Output() visibleChange = new EventEmitter<boolean>();
    @Input() set workItemId(id: number | null) {
        if (id !== this.itemId()) {
            this.item.set(null);
            this.followUpOpen = false;
            this.comment = '';
        }
        this.itemId.set(id);
    }
    @Output() edit = new EventEmitter<WorkItem>();
    @Output() move = new EventEmitter<{ item: WorkItem; status: WorkItemStatus }>();
    /** Emite el id del trabajo eliminado */
    @Output() deleted = new EventEmitter<number>();

    private readonly itemId = signal<number | null>(null);
    readonly item = signal<WorkItemDetail | null>(null);
    readonly isLoading = signal(false);

    
    readonly closureChecks = CLOSURE_CHECKS;
    readonly recordTypes: LinkedRecordType[] = ['Inspección', 'Soporte', 'Asistencia'];
    readonly eventIcons = EVENT_ICONS;
    readonly recordIcons = RECORD_ICONS;
    
    /** Estados agrupados por columna para el selector "Mover a" */
    readonly statusGroups = this.service.columns
    .filter(column => column.key !== 'unassigned')
    .map(column => ({
        label: column.label,
        items: column.statuses.map(status => ({ label: status, value: status })),
    }));
    
    followUpOpen = false;
    followUp = { situation: '', nextStep: '', nextStepDate: null as string | null };
    comment = '';
    isSaving = false;
    moveTarget: WorkItemStatus | null = null;
    readonly user_permissions_signal = computed(() => this.authService.user_permissions_signal());
    
    // Vincular un caso existente del mismo cliente
    showLinkDialog = false;
    linkOptions: any[] = [];
    linkSelected: number | null = null;
    loadingLinkOptions = false;

    showDeleteDialog = false;
    isDeleting = false;

    constructor() {
        // Recarga el detalle al cambiar de trabajo y después de cada cambio guardado
        effect(() => {
            const id = this.itemId();
            this.service.changes();
            if (id !== null) {
                untracked(() => this.load(id));
            }
        }, { allowSignalWrites: true });
    }

    private load(id: number) {
        this.isLoading.set(true);
        this.service.getDetail(id).subscribe({
            next: detail => {
                this.isLoading.set(false);
                if (this.itemId() === id) {
                    this.item.set(detail);
                }
            },
            error: (error: any) => {
                this.isLoading.set(false);
                this.utilsService.onError(WorkItemService.errorMessage(error, 'No se pudo obtener el trabajo.'));
            },
        });
    }

    close() {
        this.visible = false;
        this.visibleChange.emit(false);
    }

    eventLabel(event: WorkItemEvent): string {
        if (event.event_type === 'status' && event.to_value === 'Cerrado') {
            return 'Cerró el trabajo';
        }
        return EVENT_LABELS[event.event_type] ?? event.event_type;
    }

    // ---------- Seguimiento ----------

    openFollowUp(item: WorkItemDetail) {
        this.followUp = {
            situation: item.current_situation ?? '',
            nextStep: item.next_step ?? '',
            nextStepDate: item.next_step_date,
        };
        this.followUpOpen = true;
    }

    saveFollowUp(item: WorkItemDetail) {
        if (!this.followUp.situation.trim()) {
            this.utilsService.onWarn('Describa la situación actual.');
            return;
        }
        this.isSaving = true;
        this.service.updateFollowUp(item.id_work_item, {
            current_situation: this.followUp.situation.trim(),
            next_step: this.followUp.nextStep.trim() || null,
            next_step_date: this.followUp.nextStepDate || null,
        }, item.version).subscribe({
            next: () => {
                this.isSaving = false;
                this.followUpOpen = false;
                this.utilsService.onSuccess('Seguimiento actualizado.');
            },
            error: (error: any) => this.onError(error, 'No se pudo actualizar el seguimiento.'),
        });
    }

    addComment(item: WorkItemDetail) {
        const comment = this.comment.trim();
        if (!comment) {
            return;
        }
        this.isSaving = true;
        this.service.addComment(item.id_work_item, comment).subscribe({
            next: () => {
                this.isSaving = false;
                this.comment = '';
            },
            error: (error: any) => this.onError(error, 'No se pudo registrar el comentario.'),
        });
    }

    /** "Mover a…": se limpia tras elegir; la página valida y pide los datos que falten */
    onMove(item: WorkItemDetail, status: WorkItemStatus | null) {
        if (status && status !== item.status) {
            this.move.emit({ item, status });
        }
        setTimeout(() => this.moveTarget = null);
    }

    toggleCheck(item: WorkItemDetail, check: ClosureCheck) {
        this.isSaving = true;
        this.service.updateChecklist(item.id_work_item, check, !item[check], item.version).subscribe({
            next: () => this.isSaving = false,
            error: (error: any) => this.onError(error, 'No se pudo actualizar el cierre.'),
        });
    }

    // ---------- Casos vinculados ----------

    /** Abre "Nuevo caso" precargado con el trabajo; al guardar queda vinculado */
    createRecord(item: WorkItemDetail, type: LinkedRecordType) {
        this.router.navigate(['/nueva-inspeccion'], { queryParams: { work_item_id: item.id_work_item, type } });
    }

    openRecord(record: { id_inspection: number }) {
        this.router.navigate(['/editar-inspeccion', record.id_inspection]);
    }

    openLinkDialog(item: WorkItemDetail) {
        this.linkSelected = null;
        this.linkOptions = [];
        this.showLinkDialog = true;
        this.loadingLinkOptions = true;
        this.glpiService.getInspectionTechnical({ client_id: [item.client_id] }).subscribe({
            next: (data: any) => {
                this.loadingLinkOptions = false;
                // Solo los casos del cliente que todavía no están en ningún trabajo
                this.linkOptions = (data?.data ?? [])
                    .filter((inspection: any) => !inspection.work_item_id)
                    .map((inspection: any) => ({
                        id_inspection: inspection.id_inspection,
                        label: `${inspection.code ?? '#' + inspection.id_inspection} · ${inspection.title_ticket ?? ''}`,
                        type: inspection.type ?? 'Inspección',
                        location: inspection.location_name ?? inspection.ubication_name,
                    }));
            },
            error: (error: any) => {
                this.loadingLinkOptions = false;
                this.utilsService.onError(WorkItemService.errorMessage(error, 'No se pudieron obtener los casos del cliente.'));
            },
        });
    }

    linkRecord(item: WorkItemDetail) {
        if (!this.linkSelected) {
            this.utilsService.onWarn('Seleccione el caso a vincular.');
            return;
        }
        this.isSaving = true;
        this.service.linkInspection(item.id_work_item, this.linkSelected).subscribe({
            next: () => {
                this.isSaving = false;
                this.showLinkDialog = false;
                this.utilsService.onSuccess('Caso vinculado al trabajo.');
            },
            error: (error: any) => this.onError(error, 'No se pudo vincular el caso.'),
        });
    }

    unlinkRecord(item: WorkItemDetail, inspectionId: number) {
        this.isSaving = true;
        this.service.unlinkInspection(item.id_work_item, inspectionId).subscribe({
            next: () => {
                this.isSaving = false;
                this.utilsService.onSuccess('Caso desvinculado del trabajo.');
            },
            error: (error: any) => this.onError(error, 'No se pudo desvincular el caso.'),
        });
    }

    // ---------- Eliminar ----------

    confirmDelete() {
        this.showDeleteDialog = true;
    }

    deleteItem(item: WorkItemDetail) {
        this.isDeleting = true;
        this.service.remove(item.id_work_item).subscribe({
            next: data => {
                this.isDeleting = false;
                this.showDeleteDialog = false;
                // Se suelta el id antes de que `changes` recargue el detalle (ya no existe)
                this.itemId.set(null);
                this.item.set(null);
                const unlinked = data?.unlinked_inspections?.length ?? 0;
                this.utilsService.onSuccess(unlinked
                    ? `Trabajo ${item.code} eliminado. ${unlinked} caso(s) quedaron sin trabajo vinculado.`
                    : `Trabajo ${item.code} eliminado.`);
                this.deleted.emit(item.id_work_item);
                this.close();
            },
            error: (error: any) => {
                this.isDeleting = false;
                this.showDeleteDialog = false;
                this.onError(error, 'No se pudo eliminar el trabajo.');
            },
        });
    }

    private onError(error: any, fallback: string) {
        this.isSaving = false;
        this.utilsService.onError(WorkItemService.errorMessage(error, fallback));
        // Se recarga para descartar lo que la UI ya mostró (p. ej. un check marcado) y,
        // en un 409, trabajar sobre la versión vigente
        if (this.itemId() !== null) {
            this.load(this.itemId()!);
        }
    }
}

