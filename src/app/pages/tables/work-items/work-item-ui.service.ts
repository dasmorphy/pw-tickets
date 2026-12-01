import { Injectable } from '@angular/core';
import { ROLE_STYLES, WorkItem, WorkItemPriority, WorkItemStatus } from 'src/app/models/work-item';

const STATUS_TONES: Record<WorkItemStatus, string> = {
    'Por asignar': 'slate',
    'Pendiente de ejecutar': 'amber',
    'Programado': 'indigo',
    'En ejecución': 'blue',
    'Pendiente informe / aprobación de proforma': 'orange',
    'En validación': 'violet',
    'En pausa': 'slate',
    'En espera – cliente': 'orange',
    'Finalizado': 'green',
    'Cerrado': 'dark',
};

const SHORT_STATUS: Partial<Record<WorkItemStatus, string>> = {
    'Pendiente informe / aprobación de proforma': 'Informe / proforma',
    'En espera – cliente': 'Espera cliente',
    'Pendiente de ejecutar': 'Pendiente',
};

/** Helpers de presentación compartidos por el tablero, la tabla y el detalle */
@Injectable({ providedIn: 'root' })
export class WorkItemUiService {
    statusTone(status: WorkItemStatus): string {
        return 'tone-' + (STATUS_TONES[status] ?? 'slate');
    }

    shortStatus(status: WorkItemStatus): string {
        return SHORT_STATUS[status] ?? status;
    }

    priorityTone(priority: WorkItemPriority): string {
        return 'priority-' + priority.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    }

    roleTone(role: string | null): string {
        return 'tone-' + (ROLE_STYLES[role ?? '']?.tone ?? 'slate');
    }

    roleIcon(role: string | null): string {
        return ROLE_STYLES[role ?? '']?.icon ?? 'pi pi-inbox';
    }

    initials(name?: string | null): string {
        if (!name) {
            return '?';
        }
        return name.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
    }

    dueLabel(item: WorkItem): string {
        switch (item.next_step_state) {
            case 'overdue': return 'Próximo paso vencido';
            case 'today': return 'Próximo paso hoy';
            case 'soon': return 'Próximo paso pronto';
            default: return '';
        }
    }
}
