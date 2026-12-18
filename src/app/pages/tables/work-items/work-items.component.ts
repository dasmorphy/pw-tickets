import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { DropdownModule } from 'primeng/dropdown';
import { InputSwitchModule } from 'primeng/inputswitch';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import {
    BLOCKED_STATUSES, BoardColumn, BoardColumnKey, WORK_PRIORITIES, WorkItem, WorkItemPriority, WorkItemStatus,
    WorkItemStatusChange,
} from 'src/app/models/work-item';
import { UtilsService } from 'src/app/services/utils.service';
import { WorkItemService } from 'src/app/services/work-item.service';
import { WorkItemDetailComponent } from './work-item-detail/work-item-detail.component';
import { WorkItemFormComponent } from './work-item-form/work-item-form.component';
import { WorkItemUiService } from './work-item-ui.service';

type ViewMode = 'board' | 'table' | 'summary';

interface MoveRequest {
    item: WorkItem;
    options: WorkItemStatus[];
    needsArea: boolean;
    needsNote: boolean;
    isBlocked: boolean;
    title: string;
    hint: string;
}

const PRIORITY_WEIGHT: Record<WorkItemPriority, number> = { 'Crítica': 0, 'Alta': 1, 'Media': 2, 'Baja': 3 };

@Component({
    selector: 'app-work-items',
    standalone: true,
    imports: [
        CommonModule, FormsModule, ButtonModule, DialogModule, DropdownModule, InputSwitchModule, InputTextModule,
        InputTextareaModule, SelectButtonModule, TableModule, ToastModule, TooltipModule,
        WorkItemDetailComponent, WorkItemFormComponent,
    ],
    templateUrl: './work-items.component.html',
    styleUrls: ['./work-items.component.sass'],
})
export class WorkItemsComponent implements OnInit {
    readonly service = inject(WorkItemService);
    readonly ui = inject(WorkItemUiService);
    private readonly utilsService = inject(UtilsService);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);

    readonly viewOptions: { label: string; value: ViewMode; icon: string }[] = [
        { label: 'Tablero', value: 'board', icon: 'pi pi-th-large' },
        { label: 'Tabla', value: 'table', icon: 'pi pi-table' },
        { label: 'Resumen', value: 'summary', icon: 'pi pi-chart-bar' },
    ];
    view: ViewMode = 'board';

    readonly priorities = WORK_PRIORITIES;

    // ---------- Filtros (se aplican en el front sobre la lista del API) ----------
    readonly search = signal('');
    readonly roleFilter = signal<string | null>(null);
    readonly clientFilter = signal<number | null>(null);
    readonly assigneeFilter = signal<string | null>(null);
    readonly priorityFilter = signal<WorkItemPriority | null>(null);
    readonly onlyAlerts = signal(false);
    readonly onlyMine = signal(false);

    readonly hasFilters = computed(() => !!this.search() || this.roleFilter() !== null || this.clientFilter() !== null
        || this.assigneeFilter() !== null || this.priorityFilter() !== null || this.onlyAlerts() || this.onlyMine());

    readonly filteredItems = computed(() => {
        const term = this.normalize(this.search());
        const me = this.service.actor().user_id;

        return this.service.items().filter(item => {
            if (this.roleFilter() !== null && item.assigned_role !== this.roleFilter() && item.waiting_role !== this.roleFilter()) return false;
            if (this.clientFilter() !== null && item.client_id !== this.clientFilter()) return false;
            if (this.assigneeFilter() !== null && item.assignee_id !== this.assigneeFilter()) return false;
            if (this.priorityFilter() !== null && item.priority !== this.priorityFilter()) return false;
            if (this.onlyMine() && item.assignee_id !== me) return false;
            if (this.onlyAlerts() && !item.has_alert) return false;
            if (term) {
                const text = this.normalize(`${item.code} ${item.title} ${item.client_name ?? ''} ${item.location_name ?? ''} ${item.current_situation ?? ''}`);
                if (!text.includes(term)) return false;
            }
            return true;
        });
    });

    /** Columnas del tablero: primero retrasadas, luego prioridad y fecha del próximo paso */
    readonly board = computed(() => this.service.columns
        .filter(column => column.key !== 'unassigned' || this.service.canSeeUnassigned())
        .map(column => {
        const items = this.filteredItems()
            .filter(item => column.statuses.includes(item.status))
            .sort((a, b) =>
                Number(b.is_overdue) - Number(a.is_overdue)
                || PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]
                || (a.next_step_date ?? '9999').localeCompare(b.next_step_date ?? '9999'));
        return { column, items };
    }));

    readonly tiles = computed(() => {
        const items = this.filteredItems();
        const open = items.filter(item => item.status !== 'Cerrado');
        return {
            open: open.length,
            overdue: open.filter(item => item.is_overdue).length,
            nextStepDue: open.filter(item => item.next_step_state === 'overdue' || item.next_step_state === 'today').length,
            stale: open.filter(item => item.is_stale).length,
            unassigned: open.filter(item => item.status === 'Por asignar').length,
            pendingClose: items.filter(item => item.status === 'Finalizado').length,
        };
    });

    /** Equivalente a la hoja "Resumen" del Excel */
    readonly summaryByColumn = computed(() => {
        const total = this.filteredItems().length || 1;
        return this.board().map(({ column, items }) => ({
            column,
            count: items.length,
            percent: items.length / total * 100,
            breakdown: column.statuses.length > 1
                ? column.statuses.map(status => ({ status, count: items.filter(i => i.status === status).length }))
                : [],
        }));
    });

    readonly summaryByArea = computed(() => {
        const rows: { role: string | null; name: string }[] = [
            ...this.service.roles().map(role => ({ role: role.role as string | null, name: role.name })),
            { role: null, name: 'Por asignar' },
        ];
        return rows.map(row => {
            const items = this.filteredItems().filter(item => item.assigned_role === row.role && item.status !== 'Cerrado');
            return {
                ...row,
                icon: this.ui.roleIcon(row.role),
                open: items.length,
                overdue: items.filter(item => item.is_overdue).length,
                blocked: items.filter(item => BLOCKED_STATUSES.includes(item.status)).length,
                pendingClose: items.filter(item => item.status === 'Finalizado').length,
                stale: items.filter(item => item.is_stale).length,
            };
        }).filter(row => row.role !== null || (row.open > 0 && this.service.canSeeUnassigned()));
    });

    readonly attentionItems = computed(() => this.filteredItems()
        .filter(item => item.status !== 'Cerrado' && (item.is_overdue || item.next_step_state === 'overdue'))
        .sort((a, b) => (a.commitment_date ?? '').localeCompare(b.commitment_date ?? ''))
        .slice(0, 10));

    readonly assigneeOptions = computed(() => {
        const options = new Map<string, string>();
        this.service.items().forEach(item => {
            if (item.assignee_id) options.set(item.assignee_id, item.assignee_name ?? 'Sin nombre');
        });
        return [...options].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    });

    readonly clientOptions = computed(() => {
        const options = new Map<number, string>();
        this.service.items().forEach(item => options.set(item.client_id, item.client_name ?? `Cliente ${item.client_id}`));
        return [...options].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    });

    // ---------- Detalle / formulario ----------
    showDetail = false;
    showForm = false;
    selectedId: number | null = null;
    formItem: WorkItem | null = null;

    // ---------- Arrastrar y soltar ----------
    readonly draggedId = signal<number | null>(null);
    readonly dragOver = signal<BoardColumnKey | null>(null);

    // ---------- Diálogo de movimiento ----------
    moveRequest: MoveRequest | null = null;
    showMove = false;
    moveStatus: WorkItemStatus | null = null;
    moveRole: string | null = null;
    moveWaitingRole: string | null = null;
    moveNote = '';
    isMoving = false;

    ngOnInit() {
        this.service.loadCatalogs().subscribe({
            error: (error: any) => this.utilsService.onError(
                WorkItemService.errorMessage(error, 'No se pudieron obtener los catálogos del tablero.')),
        });
        this.refresh();

        // /trabajos?id=X abre el detalle (al volver de crear un caso o desde una notificación).
        // Se escucha el parámetro porque la notificación de la campana puede llegar con el tablero ya abierto
        this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
            const id = Number(params.get('id'));
            if (id) {
                this.selectedId = id;
                this.showDetail = true;
            }
        });
    }

    /** Al cerrar el detalle se quita ?id= para que otro clic a la misma tarea vuelva a abrirlo */
    onDetailVisibleChange(visible: boolean) {
        if (!visible && this.route.snapshot.queryParamMap.has('id')) {
            this.router.navigate([], { relativeTo: this.route, queryParams: { id: null }, queryParamsHandling: 'merge', replaceUrl: true });
        }
    }

    refresh() {
        this.service.loadItems().subscribe({
            error: (error: any) => this.utilsService.onError(
                WorkItemService.errorMessage(error, 'No se pudieron obtener los trabajos.')),
        });
    }

    // ---------- Acciones ----------

    openDetail(item: WorkItem) {
        this.selectedId = item.id_work_item;
        this.showDetail = true;
    }

    openCreate() {
        this.formItem = null;
        this.showForm = true;
    }

    openEdit(item: WorkItem) {
        this.formItem = item;
        this.showForm = true;
    }

    onDeleted() {
        this.showDetail = false;
        this.selectedId = null;
        this.onDetailVisibleChange(false);
    }

    onSaved(id: number) {
        this.selectedId = id;
        this.showDetail = true;
    }

    clearFilters() {
        this.search.set('');
        this.roleFilter.set(null);
        this.clientFilter.set(null);
        this.assigneeFilter.set(null);
        this.priorityFilter.set(null);
        this.onlyAlerts.set(false);
        this.onlyMine.set(false);
    }

    filterAttention() {
        this.clearFilters();
        this.onlyAlerts.set(true);
        this.view = 'board';
    }

    // Drag & drop nativo (HTML5)
    onDragStart(event: DragEvent, item: WorkItem) {
        if (!item.can_follow_up || item.status === 'Cerrado') {
            event.preventDefault();
            return;
        }
        this.draggedId.set(item.id_work_item);
        event.dataTransfer?.setData('text/plain', String(item.id_work_item));
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
        }
    }

    onDragEnd() {
        this.draggedId.set(null);
        this.dragOver.set(null);
    }

    onDragOver(event: DragEvent, column: BoardColumn) {
        if (this.draggedId() === null) {
            return;
        }
        event.preventDefault();
        this.dragOver.set(column.key);
    }

    onDragLeave(event: DragEvent, column: BoardColumn) {
        const related = event.relatedTarget as Node | null;
        if (!related || !(event.currentTarget as HTMLElement).contains(related)) {
            if (this.dragOver() === column.key) {
                this.dragOver.set(null);
            }
        }
    }

    onDrop(event: DragEvent, column: BoardColumn) {
        event.preventDefault();
        const item = this.service.items().find(i => i.id_work_item === this.draggedId());
        this.onDragEnd();
        if (!item || column.statuses.includes(item.status)) {
            return;
        }
        this.requestMove(item, column.statuses[0], column);
    }

    /** Desde el detalle ("Mover a…" o "Cerrar trabajo") */
    onMoveFromDetail(event: { item: WorkItem; status: WorkItemStatus }) {
        this.requestMove(event.item, event.status, this.service.column(event.status), true);
    }

    /**
     * Pre-valida en el front (las mismas reglas del API, que es quien decide) y
     * pide los datos que falten: rol al salir de "Por asignar", motivo en
     * "Bloqueado", situación en "Finalizado".
     */
    requestMove(item: WorkItem, target: WorkItemStatus, column: BoardColumn, exactStatus = false) {
        if (!item.can_follow_up) {
            this.utilsService.onWarn('No tienes permisos para mover este trabajo.');
            return;
        }
        if (column.key === 'unassigned') {
            this.utilsService.onWarn('Para dejar un trabajo sin área, edítalo y quita el área.');
            return;
        }
        if (column.key === 'closed') {
            if (!item.can_manage) {
                this.utilsService.onWarn('Solo el jefe del área puede cerrar trabajos.');
                return;
            }
            if (item.status !== 'Finalizado') {
                this.utilsService.onWarn('Solo se cierran trabajos finalizados.');
                return;
            }
            if (this.service.closureProgress(item) < 3) {
                this.utilsService.onWarn('Completa informe, Visión y facturación antes de cerrar.');
                return;
            }
        }

        const needsArea = item.status === 'Por asignar';
        if (needsArea && !this.service.isAdmin()) {
            this.utilsService.onWarn('Solo el administrador asigna el área de trabajos sin asignar.');
            return;
        }

        const isBlocked = column.key === 'blocked';
        const needsNote = isBlocked || column.key === 'finished';
        if (!needsArea && !needsNote && column.key !== 'closed') {
            this.saveMove(item, { status: target });
            return;
        }

        this.moveRequest = {
            item,
            options: isBlocked && !exactStatus ? column.statuses : [target],
            needsArea,
            needsNote,
            isBlocked,
            title: column.key === 'closed' ? 'Cerrar trabajo' : `Mover a «${column.label}»`,
            hint: isBlocked ? 'Indica qué está frenando el trabajo y, si aplica, qué área debe actuar.'
                : column.key === 'finished' ? 'Describe cómo quedó el trabajo. Luego completa informe, Visión y facturación.'
                    : column.key === 'closed' ? 'El trabajo quedará cerrado y solo lectura.'
                        : 'Asigna el área responsable para que su jefe lo gestione.',
        };
        this.moveStatus = target;
        this.moveRole = null;
        this.moveWaitingRole = item.waiting_role;
        this.moveNote = '';
        this.showMove = true;
    }

    confirmMove() {
        const request = this.moveRequest;
        if (!request || !this.moveStatus) {
            return;
        }
        if (request.needsArea && !this.moveRole) {
            this.utilsService.onWarn('Selecciona el área responsable.');
            return;
        }
        if (request.needsNote && !this.moveNote.trim()) {
            this.utilsService.onWarn('El motivo / situación es obligatorio.');
            return;
        }
        this.saveMove(request.item, {
            status: this.moveStatus,
            note: this.moveNote.trim() || null,
            assigned_role: request.needsArea ? this.moveRole : undefined,
            waiting_role: request.isBlocked ? this.moveWaitingRole : undefined,
        }, true);
    }

    private saveMove(item: WorkItem, change: WorkItemStatusChange, fromDialog = false) {
        this.isMoving = true;
        this.service.changeStatus(item.id_work_item, { ...change, version: item.version }).subscribe({
            next: () => {
                this.isMoving = false;
                this.utilsService.onSuccess(`${item.code} movido a «${change.status}».`);
                if (fromDialog) {
                    this.showMove = false;
                    this.moveRequest = null;
                }
            },
            error: (error: any) => {
                this.isMoving = false;
                this.utilsService.onError(WorkItemService.errorMessage(error, 'No se pudo mover el trabajo.'));
                if (error?.status === 409) {
                    this.refresh();
                }
            },
        });
    }

    private normalize(value: string): string {
        return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    }
}
