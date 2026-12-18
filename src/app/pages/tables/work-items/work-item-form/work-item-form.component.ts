import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { DropdownModule } from 'primeng/dropdown';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { AREA_MEMBER_ROLES, WORK_PRIORITIES, WorkItem, WorkItemDraft } from 'src/app/models/work-item';
import { GlpiService } from 'src/app/services/glpi.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';
import { WorkItemService } from 'src/app/services/work-item.service';
import { WorkItemUiService } from '../work-item-ui.service';

interface UserOption {
    id_user: string;
    name: string;
    role: string | null;
}

@Component({
    selector: 'app-work-item-form',
    standalone: true,
    imports: [CommonModule, ReactiveFormsModule, ButtonModule, DialogModule, DropdownModule, InputTextModule, InputTextareaModule],
    templateUrl: './work-item-form.component.html',
    styleUrls: ['./work-item-form.component.sass'],
})
export class WorkItemFormComponent {
    private readonly fb = inject(FormBuilder);
    private readonly utilsService = inject(UtilsService);
    private readonly glpiService = inject(GlpiService);
    private readonly userService = inject(UserService);
    readonly service = inject(WorkItemService);
    readonly ui = inject(WorkItemUiService);

    @Input() visible = false;
    @Output() visibleChange = new EventEmitter<boolean>();
    /** Trabajo a editar; null = nuevo */
    @Input() workItem: WorkItem | null = null;
    @Output() saved = new EventEmitter<number>();

    readonly priorities = WORK_PRIORITIES;
    clients: any[] = [];
    locations: any[] = [];
    areaUsers: UserOption[] = [];
    loadingClients = false;
    loadingLocations = false;
    loadingUsers = false;
    isSaving = false;

    form = this.fb.group({
        client_id: [null as number | null, Validators.required],
        location_id: [null as number | null],
        title: ['', [Validators.required, Validators.maxLength(200)]],
        description: [''],
        assigned_role: [null as string | null],
        assignee_id: [null as string | null],
        priority: ['Media', Validators.required],
        scheduled_date: [null as string | null],
        commitment_date: [null as string | null],
        current_situation: [''],
        next_step: [''],
        next_step_date: [null as string | null],
    });

    constructor() {
        this.form.controls.client_id.valueChanges.subscribe(clientId => this.loadLocations(clientId));
        this.form.controls.assigned_role.valueChanges.subscribe(role => this.loadAreaUsers(role));
    }

    get isEdit(): boolean {
        return this.workItem !== null;
    }

    /** Al crear, un jefe solo crea para su rol. Al editar, el jefe puede pasarlo a otra área */
    get areaLocked(): boolean {
        return !this.service.isAdmin() && !this.isEdit;
    }

    /** Solo admin_tlsg deja un trabajo sin área (Por asignar) */
    get areaClearable(): boolean {
        return this.service.canSeeUnassigned();
    }

    isInvalid(control: string): boolean {
        const field = this.form.get(control);
        return !!field && field.invalid && field.touched;
    }

    close() {
        this.visible = false;
        this.visibleChange.emit(false);
    }

    /** Se llama al abrir el diálogo: carga el trabajo o limpia el formulario */
    onShow() {
        const item = this.workItem;
        this.form.reset({
            client_id: item?.client_id ?? null,
            location_id: item?.location_id ?? null,
            title: item?.title ?? '',
            description: item?.description ?? '',
            assigned_role: item ? item.assigned_role : this.service.managedRole(),
            assignee_id: item?.assignee_id ?? null,
            priority: item?.priority ?? 'Media',
            scheduled_date: item?.scheduled_date ?? null,
            commitment_date: item?.commitment_date ?? null,
            current_situation: item?.current_situation ?? '',
            next_step: item?.next_step ?? '',
            next_step_date: item?.next_step_date ?? null,
        });

        if (this.areaLocked) {
            this.form.controls.assigned_role.disable({ emitEvent: false });
        } else {
            this.form.controls.assigned_role.enable({ emitEvent: false });
        }

        if (!this.clients.length) {
            this.loadClients();
        }
    }

    save() {
        if (this.form.invalid) {
            this.form.markAllAsTouched();
            return;
        }

        const value = this.form.getRawValue();
        const draft: WorkItemDraft = {
            client_id: value.client_id!,
            location_id: value.location_id ?? null,
            title: value.title!.trim(),
            description: value.description?.trim() || null,
            assigned_role: value.assigned_role ?? null,
            assignee_id: value.assignee_id ?? null,
            priority: value.priority as WorkItemDraft['priority'],
            scheduled_date: value.scheduled_date || null,
            commitment_date: value.commitment_date || null,
            current_situation: value.current_situation?.trim() || null,
            next_step: value.next_step?.trim() || null,
            next_step_date: value.next_step_date || null,
        };

        this.isSaving = true;
        const item = this.workItem;
        const request = item
            ? this.service.update(item.id_work_item, draft, item.version)
            : this.service.create(draft);

        request.subscribe({
            next: (data: any) => {
                this.isSaving = false;
                const id = item?.id_work_item ?? data?.id_work_item;
                this.utilsService.onSuccess(item ? 'Trabajo actualizado.' : `Trabajo ${data?.code} creado.`);
                this.saved.emit(id);
                this.close();
            },
            error: (error: any) => {
                this.isSaving = false;
                this.utilsService.onError(WorkItemService.errorMessage(error, 'No se pudo guardar el trabajo.'));
            },
        });
    }

    private loadClients() {
        this.loadingClients = true;
        this.glpiService.getClients().subscribe({
            next: (data: any) => {
                this.loadingClients = false;
                this.clients = data?.data ?? [];
            },
            error: (error: any) => {
                this.loadingClients = false;
                console.log(error);
                this.utilsService.onError('No se pudieron obtener los clientes.');
            },
        });
    }

    private loadLocations(clientId: number | null) {
        this.locations = [];
        if (!clientId) {
            this.form.controls.location_id.setValue(null, { emitEvent: false });
            return;
        }
        this.loadingLocations = true;
        this.glpiService.getLocationsClient(clientId).subscribe({
            next: (data: any) => {
                this.loadingLocations = false;
                this.locations = data?.data ?? [];
                const locationId = this.form.controls.location_id.value;
                if (locationId !== null && !this.locations.some(l => l.id_location === locationId)) {
                    this.form.controls.location_id.setValue(null, { emitEvent: false });
                }
            },
            error: (error: any) => {
                this.loadingLocations = false;
                console.log(error);
                this.utilsService.onError('No se pudieron obtener las ubicaciones del cliente.');
            },
        });
    }

    /** Responsables posibles: usuarios con los roles del área elegida */
    private loadAreaUsers(role: string | null) {
        this.areaUsers = [];
        let users: string[] | undefined;
        // El responsable del trabajo solo se conserva mientras el área sea la original
        const current = this.workItem;
        const keepCurrent = !!current?.assignee_id && role === current.assigned_role;
        if (!keepCurrent) {
            this.form.controls.assignee_id.setValue(null, { emitEvent: false });
        }
        const roles = role ? AREA_MEMBER_ROLES[role] ?? [role] : [];
        if (!roles.length) {
            this.form.controls.assignee_id.setValue(null, { emitEvent: false });
            return;
        }

        if (roles.includes('proyectos')) {
            users = [];
            users.push('e814c1bf-6626-43da-ac32-b0369a6e9c06'); // Francisco Arroyo
        }

        if (roles.includes('jefe_sistemas')) {
            users = [];
            users.push('fce8fe78-169b-4e9b-bc07-030345265e1d'); // Robin Soledispa
        }

        this.loadingUsers = true;
        this.userService.getUsers({ roles, users }).subscribe({
            next: (data: any) => {
                this.loadingUsers = false;
                this.areaUsers = (data?.data ?? []).map((user: any) => ({
                    id_user: user.id_user,
                    name: user.attributes?.fullname ?? user.user,
                    role: user.role?.name ?? user.role ?? null,
                }));
                // En el área original se conserva el responsable actual aunque ya no tenga ese rol
                if (keepCurrent && !this.areaUsers.some(u => u.id_user === current!.assignee_id)) {
                    this.areaUsers = [{ id_user: current!.assignee_id!, name: current!.assignee_name ?? 'Responsable actual', role: null },
                        ...this.areaUsers];
                }
                const assigneeId = this.form.controls.assignee_id.value;
                if (assigneeId && !this.areaUsers.some(u => u.id_user === assigneeId)) {
                    this.form.controls.assignee_id.setValue(null, { emitEvent: false });
                }
            },
            error: (error: any) => {
                this.loadingUsers = false;
                console.log(error);
            },
        });
    }
}
