import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { environment } from 'src/environments/environment.development';
import {
    BOARD_COLUMNS, BoardColumn, ClosureCheck, WorkItem, WorkItemCatalogs, WorkItemDetail, WorkItemDraft,
    WorkItemStatus, WorkItemStatusChange,
} from '../models/work-item';
import { UserService } from './user.service';

/** Rol que ve la columna "Por asignar" y deja trabajos sin área */
const UNASSIGNED_MANAGER_ROLE = 'admin_tlsg';

/** Datos de la sesión que el API usa para visibilidad y permisos */
interface WorkItemActor {
    role: string;
    user: string | null;
    user_id: string | null;
}

/**
 * Tablero de trabajos (proxy-glpi-api /work-items).
 * Guarda la lista visible para el usuario en un signal; cada acción llama al API,
 * recarga la lista y avanza `changes` para que el detalle abierto se refresque.
 */
@Injectable({ providedIn: 'root' })
export class WorkItemService {
    private readonly http = inject(HttpClient);
    private readonly userService = inject(UserService);
    private readonly baseUrl = `${environment.apiTicket}/rest/proxy-glpi-api/v1.0/work-items`;

    readonly columns = BOARD_COLUMNS;

    readonly items = signal<WorkItem[]>([]);
    readonly isLoading = signal(false);
    readonly catalogs = signal<WorkItemCatalogs | null>(null);
    /** Se incrementa después de cada cambio guardado */
    readonly changes = signal(0);

    readonly roles = computed(() => this.catalogs()?.roles ?? []);

    readonly isAdmin = computed(() => {
        const catalogs = this.catalogs();
        return !!catalogs && catalogs.admin_roles.includes(this.actor().role);
    });

    /** Rol cuyo tablero gestiona el usuario (coordinador_tecnico -> jefe_tecnico) */
    readonly managedRole = computed(() => {
        const catalogs = this.catalogs();
        if (!catalogs) {
            return null;
        }
        const role = catalogs.role_aliases[this.actor().role] ?? this.actor().role;
        return catalogs.roles.some(item => item.role === role) ? role : null;
    });

    readonly canCreate = computed(() => this.isAdmin() || this.managedRole() !== null);

    /** Solo admin_tlsg ve y gestiona la bandeja "Por asignar" */
    canSeeUnassigned(): boolean {
        return this.actor().role === UNASSIGNED_MANAGER_ROLE;
    }

    // ---------- Sesión ----------

    actor(): WorkItemActor {
        const session: any = this.userService.getDataSession();
        return {
            role: session?.role ?? '',
            user: session?.user ?? null,
            user_id: session?.id_user ?? null,
        };
    }

    private actorParams(): HttpParams {
        const actor = this.actor();
        let params = new HttpParams().set('role', actor.role);
        if (actor.user) params = params.set('user', actor.user);
        if (actor.user_id) params = params.set('user_id', actor.user_id);
        return params;
    }

    private body(data: object) {
        return { data: { ...data, ...this.actor() } };
    }

    // ---------- Consultas ----------

    loadCatalogs(): Observable<WorkItemCatalogs> {
        return this.http.get<any>(`${this.baseUrl}/catalogs`).pipe(
            map(response => response?.data as WorkItemCatalogs),
            tap(catalogs => this.catalogs.set(catalogs)),
        );
    }

    /** Recarga la lista del tablero. Los filtros se aplican en el front sobre esta lista */
    loadItems(includeClosed = false): Observable<WorkItem[]> {
        this.isLoading.set(true);
        let params = this.actorParams();
        if (includeClosed) {
            params = params.set('include_closed', true);
        }
        return this.http.get<any>(this.baseUrl, { params }).pipe(
            map(response => (response?.data ?? []) as WorkItem[]),
            tap({
                next: items => {
                    this.items.set(items);
                    this.isLoading.set(false);
                },
                error: () => this.isLoading.set(false),
            }),
        );
    }

    getDetail(id: number): Observable<WorkItemDetail> {
        return this.http.get<any>(`${this.baseUrl}/${id}`, { params: this.actorParams() }).pipe(
            map(response => response?.data as WorkItemDetail),
        );
    }

    // ---------- Acciones ----------

    create(draft: WorkItemDraft): Observable<{ id_work_item: number; code: string }> {
        return this.mutate(this.http.post<any>(this.baseUrl, this.body(draft)));
    }

    update(id: number, draft: WorkItemDraft, version: number) {
        return this.mutate(this.http.put<any>(`${this.baseUrl}/${id}`, this.body({ ...draft, version })));
    }

    /** Borrado lógico; las inspecciones vinculadas solo quedan sin work_item_id */
    remove(id: number) {
        return this.mutate<{ id_work_item: number; unlinked_inspections: number[] }>(
            this.http.delete<any>(`${this.baseUrl}/${id}`, { params: this.actorParams() }),
        );
    }

    changeStatus(id: number, change: WorkItemStatusChange) {
        return this.mutate(this.http.post<any>(`${this.baseUrl}/${id}/status`, this.body(change)));
    }

    updateFollowUp(id: number, data: { current_situation: string; next_step: string | null; next_step_date: string | null }, version: number) {
        return this.mutate(this.http.post<any>(`${this.baseUrl}/${id}/follow-up`, this.body({ ...data, version })));
    }

    updateChecklist(id: number, check: ClosureCheck, value: boolean, version: number) {
        return this.mutate(this.http.post<any>(`${this.baseUrl}/${id}/checklist`, this.body({ [check]: value, version })));
    }

    addComment(id: number, comment: string) {
        return this.mutate(this.http.post<any>(`${this.baseUrl}/${id}/comments`, this.body({ comment })));
    }

    linkInspection(id: number, inspectionId: number) {
        return this.mutate(this.http.post<any>(`${this.baseUrl}/${id}/inspections`, this.body({ inspection_id: inspectionId })));
    }

    unlinkInspection(id: number, inspectionId: number) {
        return this.mutate(this.http.delete<any>(`${this.baseUrl}/${id}/inspections/${inspectionId}`, {
            params: this.actorParams(),
        }));
    }

    /** Tras guardar: recarga la lista y avisa al detalle abierto */
    private mutate<T = any>(request: Observable<any>): Observable<T> {
        return request.pipe(
            map(response => response?.data as T),
            tap(() => {
                this.changes.update(value => value + 1);
                this.loadItems().subscribe({ error: error => console.log(error) });
            }),
        );
    }

    // ---------- Helpers ----------

    column(status: WorkItemStatus): BoardColumn {
        return this.columns.find(column => column.statuses.includes(status))!;
    }

    roleName(role: string | null | undefined): string {
        return this.roles().find(item => item.role === role)?.name ?? 'Por asignar';
    }

    closureProgress(item: WorkItem): number {
        return [item.report_delivered, item.uploaded_to_vision, item.invoiced].filter(Boolean).length;
    }

    /** Mensaje de error del API (CustomAPIException) o uno por defecto */
    static errorMessage(error: any, fallback: string): string {
        return error?.error?.message ?? fallback;
    }
}
