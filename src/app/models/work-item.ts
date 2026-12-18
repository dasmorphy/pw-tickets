// Modelo del tablero de trabajos (proxy-glpi-api /work-items, sección 9 de docs/logica-negocio.md del back).
// El "área" de un trabajo es el rol que lo gestiona (assigned_role).

export type WorkItemStatus =
    | 'Por asignar'
    | 'Pendiente de ejecutar'
    | 'Programado'
    | 'En ejecución'
    | 'Pendiente informe / aprobación de proforma'
    | 'En validación'
    | 'En pausa'
    | 'En espera – cliente'
    | 'Finalizado'
    | 'Cerrado';

export type WorkItemPriority = 'Baja' | 'Media' | 'Alta' | 'Crítica';

export type DueState = 'overdue' | 'today' | 'soon' | null;

export type LinkedRecordType = 'Inspección' | 'Soporte' | 'Asistencia';

export type WorkItemEventType =
    | 'created'
    | 'edited'
    | 'status'
    | 'area'
    | 'assignee'
    | 'follow_up'
    | 'comment'
    | 'checklist'
    | 'linked'
    | 'unlinked'
    | 'deleted';

/** Checks de cierre: reemplazan los estados "Finalizado – pendiente ..." del Excel */
export type ClosureCheck = 'report_delivered' | 'uploaded_to_vision' | 'invoiced';

export interface WorkItem {
    id_work_item: number;
    code: string;
    client_id: number;
    client_name: string | null;
    location_id: number | null;
    location_name: string | null;
    title: string;
    description: string | null;
    status: WorkItemStatus;
    /** Rol dueño; null = Por asignar */
    assigned_role: string | null;
    area_name: string;
    /** Rol que tiene la pelota mientras está bloqueado */
    waiting_role: string | null;
    waiting_area_name: string | null;
    assignee_id: string | null;
    assignee_name: string | null;
    priority: WorkItemPriority;
    scheduled_date: string | null;
    commitment_date: string | null;
    current_situation: string | null;
    next_step: string | null;
    next_step_date: string | null;
    report_delivered: boolean;
    uploaded_to_vision: boolean;
    invoiced: boolean;
    closed_at: string | null;
    version: number;
    linked_count: number;
    // Calculados por el API
    is_overdue: boolean;
    next_step_state: DueState;
    days_since_update: number;
    is_stale: boolean;
    has_alert: boolean;
    // Permisos del usuario de la sesión sobre el trabajo
    can_manage: boolean;
    can_follow_up: boolean;
    created_by: string | null;
    created_at: string;
    updated_by: string | null;
    updated_at: string;
}

export interface WorkItemEvent {
    id_event: number;
    event_type: WorkItemEventType;
    from_value: string | null;
    to_value: string | null;
    note: string | null;
    inspection_id: number | null;
    created_by: string | null;
    created_by_role: string | null;
    created_at: string;
}

/** Inspección / soporte / asistencia vinculada (solo referencia: su estado no mueve el trabajo) */
export interface LinkedRecord {
    id_inspection: number;
    code: string | null;
    type: LinkedRecordType | null;
    title_ticket: string | null;
    status: string | null;
    management_area: string | null;
    management_status: string | null;
    created_at: string;
}

export interface WorkItemDetail extends WorkItem {
    events: WorkItemEvent[];
    linked_records: LinkedRecord[];
}

export interface WorkRole {
    role: string;
    name: string;
}

export interface WorkItemCatalogs {
    roles: WorkRole[];
    role_aliases: Record<string, string>;
    admin_roles: string[];
    statuses: WorkItemStatus[];
    blocked_statuses: WorkItemStatus[];
    note_required_statuses: WorkItemStatus[];
    priorities: WorkItemPriority[];
    closure_checks: { field: ClosureCheck; label: string }[];
    stale_days: number;
    closed_visible_days: number;
}

/** Campos del formulario de crear / editar */
export interface WorkItemDraft {
    client_id: number;
    location_id: number | null;
    title: string;
    description: string | null;
    assigned_role: string | null;
    assignee_id: string | null;
    priority: WorkItemPriority;
    scheduled_date: string | null;
    commitment_date: string | null;
    current_situation: string | null;
    next_step: string | null;
    next_step_date: string | null;
}

export interface WorkItemStatusChange {
    status: WorkItemStatus;
    note?: string | null;
    assigned_role?: string | null;
    waiting_role?: string | null;
    version?: number;
}

export type BoardColumnKey = 'unassigned' | 'pending' | 'scheduled' | 'in_progress' | 'blocked' | 'finished' | 'closed';

export interface BoardColumn {
    key: BoardColumnKey;
    label: string;
    icon: string;
    hint: string;
    statuses: WorkItemStatus[];
}

/** Columnas del tablero (presentación; los estados válidos los define el API) */
export const BOARD_COLUMNS: BoardColumn[] = [
    { key: 'unassigned', label: 'Por asignar', icon: 'pi pi-inbox', hint: 'Sin área responsable', statuses: ['Por asignar'] },
    { key: 'pending', label: 'Pendiente', icon: 'pi pi-clock', hint: 'Por programar o ejecutar', statuses: ['Pendiente de ejecutar'] },
    { key: 'scheduled', label: 'Programado', icon: 'pi pi-calendar', hint: 'Con fecha definida', statuses: ['Programado'] },
    { key: 'in_progress', label: 'En ejecución', icon: 'pi pi-cog', hint: 'Personal trabajando', statuses: ['En ejecución'] },
    {
        key: 'blocked', label: 'Bloqueado', icon: 'pi pi-pause-circle', hint: 'Esperando a alguien',
        statuses: ['Pendiente informe / aprobación de proforma', 'En validación', 'En pausa', 'En espera – cliente'],
    },
    { key: 'finished', label: 'Finalizado', icon: 'pi pi-check-circle', hint: 'Pendiente de cierre', statuses: ['Finalizado'] },
    { key: 'closed', label: 'Cerrado', icon: 'pi pi-lock', hint: 'Informe, Visión y facturado', statuses: ['Cerrado'] },
];

export const BLOCKED_STATUSES: WorkItemStatus[] = BOARD_COLUMNS.find(column => column.key === 'blocked')!.statuses;

export const WORK_PRIORITIES: WorkItemPriority[] = ['Baja', 'Media', 'Alta', 'Crítica'];

export const CLOSURE_CHECKS: { key: ClosureCheck; label: string; icon: string }[] = [
    { key: 'report_delivered', label: 'Informe entregado', icon: 'pi pi-file' },
    { key: 'uploaded_to_vision', label: 'Caso subido a Visión', icon: 'pi pi-cloud-upload' },
    { key: 'invoiced', label: 'Facturado', icon: 'pi pi-dollar' },
];

/** Presentación de cada rol del tablero (icono y color); el nombre viene del API */
export const ROLE_STYLES: Record<string, { icon: string; tone: string }> = {
    jefe_tecnico: { icon: 'pi pi-wrench', tone: 'blue' },
    jefe_comercial: { icon: 'pi pi-briefcase', tone: 'orange' },
    proyectos: { icon: 'pi pi-sitemap', tone: 'violet' },
    jefe_sistemas: { icon: 'pi pi-server', tone: 'teal' },
    jefe_contable: { icon: 'pi pi-calculator', tone: 'green' },
};

/** Roles de los usuarios que pueden ser responsables de un trabajo de cada área */
export const AREA_MEMBER_ROLES: Record<string, string[]> = {
    jefe_tecnico: ['jefe_tecnico', 'coordinador_tecnico', 'tecnico'],
    jefe_comercial: ['jefe_comercial', 'asesor_ventas'],
    proyectos: ['proyectos'],
    jefe_sistemas: ['jefe_sistemas'],
    jefe_contable: ['jefe_contable'],
};
