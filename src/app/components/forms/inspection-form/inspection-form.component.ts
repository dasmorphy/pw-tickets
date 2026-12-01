import { CommonModule } from '@angular/common';
import { Component, inject, Input } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CalendarModule } from 'primeng/calendar';
import { CheckboxModule } from 'primeng/checkbox';
import { DropdownModule } from 'primeng/dropdown';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { ToastModule } from 'primeng/toast';
import { GlpiService } from 'src/app/services/glpi.service';
import { UtilsService } from 'src/app/services/utils.service';
import { InputTextModule } from "primeng/inputtext";
import { UserService } from 'src/app/services/user.service';
import { MultiSelectModule } from 'primeng/multiselect';
import { DocumentUploadComponent } from '../document-upload/document-upload.component';
import { WorkItemService } from 'src/app/services/work-item.service';
import { WorkItemDetail } from 'src/app/models/work-item';

@Component({
    selector: 'app-inspection-form',
    standalone: true,
    imports: [
        CommonModule,
        RouterModule,
        ButtonModule,
        CalendarModule,
        CheckboxModule,
        DropdownModule,
        InputNumberModule,
        InputTextareaModule,
        ToastModule,
        FormsModule,
        ReactiveFormsModule,
        InputTextModule,
        MultiSelectModule,
        DocumentUploadComponent
    ],
    templateUrl: './inspection-form.component.html',
    styleUrls: ['./inspection-form.component.sass']
})
export class InspectionFormComponent {
    
    private glpiService = inject(GlpiService);
    private utilsService = inject(UtilsService);
    private userService = inject(UserService);
    private workItemService = inject(WorkItemService);
    
    ticketForm: FormGroup;
    
    type: string[] = ["Inspección", "Soporte", "Asistencia"];
    // Tipos que usan fecha inicio/fin (el Soporte no continúa el flujo; la Asistencia sí)
    readonly SUPPORT_TYPES = ['Soporte', 'Asistencia'];
    clientsOptions: any[] = [];
    ubicationsOptions: any[] = [];
    user_session: any;
    ticketIdEdit: number;
    
    caseTypeOptions = ['Requiere cotización', 'Interno', 'Garantía', 'Aprobado directo'];
    priorityOptions = ['Urgente', 'Alta', 'Media', 'Baja'];
    managementStatusOptions = ['No iniciado', 'En proceso', 'Completado', 'No aplica'];
    statusOptions = ['Nuevo', 'En levantamiento', 'Pendiente de información', 'Listo para cotizar', 'En cotización',
        'Listo para ejecutar', 'En ejecución', 'Cerrado', 'Cancelado'
    ];
    nextActionsOptions = ['Cotización', 'Inspección'];
    readonly nextActions = ['Facturar', 'Solicitar reunión con cliente', 'En revisión por cliente'];
    readonly actionOwners = ['Asesor', 'Área técnica', 'Contabilidad'];
    users_intern: any = [];
    minDate: Date = new Date();
    documents: File[] = [];
    /** Caso creado desde un trabajo del tablero (/nueva-inspeccion?work_item_id=X&type=Soporte) */
    workItemId: number | null = null;
    workItem: WorkItemDetail | null = null;
    private pendingResponsibleId: string | null = null;


    constructor(private fb: FormBuilder, private route: ActivatedRoute, private router: Router) {
        this.ticketForm = this.fb.group({
            client_id: ['', Validators.required],
            client_name: ['', Validators.required],
            ubication_name: ['', Validators.required],
            ubication_id: ['', Validators.required],
            contact: ['', Validators.required],
            type: ['Inspección', Validators.required],
            case_type: ['', Validators.required],
            priority: [null, Validators.required],
            management_status: [null, Validators.required],
            // status: [null, Validators.required],
            commitment_date: ['', Validators.required],
            // Solo para Soporte, en lugar de commitment_date
            start_date: [null],
            end_date: [null],
            // Solo Soporte / Asistencia: id_user del personal técnico (como al crear un proyecto)
            assigned_technicians: [[] as string[]],
            // requires_material: [false],
            requires_monitoring: [false],
            title_ticket: ['', Validators.required],
            responsible_id: ['', Validators.required],
            responsible_name: [''],
            observations: [''],
        });

        this.ticketForm.get('type')!.valueChanges.subscribe(type => this.applyTypeValidators(type));
        this.applyTypeValidators(this.ticketForm.get('type')!.value);
    }

    get isSupport(): boolean {
        return this.SUPPORT_TYPES.includes(this.ticketForm.get('type')?.value);
    }

    /** Soporte y Asistencia usan fecha inicio y fin y personal técnico; Inspección, la fecha compromiso. */
    private applyTypeValidators(type: string) {
        const support = this.SUPPORT_TYPES.includes(type);
        const required = (name: string, isRequired: boolean) => {
            const control = this.ticketForm.get(name)!;
            control.setValidators(isRequired ? Validators.required : null);
            control.updateValueAndValidity({ emitEvent: false });
        };
        required('commitment_date', !support);
        required('start_date', support);
        required('end_date', support);
        required('assigned_technicians', support);
    }
    
    ngOnInit() {
        this.user_session = this.userService.getDataSession();
        const inspectionId = this.route.snapshot.paramMap.get('id_inspection');
        if (inspectionId) {
            this.ticketIdEdit = Number(inspectionId);
        } else {
            const workItemId = Number(this.route.snapshot.queryParamMap.get('work_item_id'));
            this.workItemId = workItemId || null;
            const type = this.route.snapshot.queryParamMap.get('type');
            if (type && this.type.includes(type)) {
                this.ticketForm.patchValue({ type });
            }
        }
        // En modo edición, fetchClients carga el registro cuando ya existen los clientes
        this.fetchClients();
        this.fetchUsers();
    }

    fetchUsers() {
        const filters = {
            roles: ['jefe_tecnico', 'tecnico',
                'coordinador_tecnico'
            ],
            users: [
                'e814c1bf-6626-43da-ac32-b0369a6e9c06',
                'f7f14541-935b-4132-a98d-4fcbda71f2a8',
                'fce8fe78-169b-4e9b-bc07-030345265e1d',
                '05a0caad-4eb7-4a5a-bcd9-89d497564345'
            ]
        }
        this.userService.getUsers(filters).subscribe({
            next: (data: any) => {
                this.users_intern = (data?.data ?? []).map((user: any) => ({
                ...user,
                fullname: user.attributes?.fullname
                }));
                this.applyPendingResponsible();
            },
            error: (error: any) => {
                console.log(error);
            }
        });
    }

    changeResponsible(value: string) {
        const name_responsible = this.users_intern.find((user: any) => user.id_user == value);
        
        console.log(name_responsible)
        this.ticketForm.patchValue({
            responsible_name: name_responsible?.fullname ?? ''
        })

    }

    loadTicket(): void {
        console.log(this.ticketIdEdit)

        this.glpiService.getInspectionTechnical({'id_inspection': this.ticketIdEdit}).subscribe({
            next: (data: any) => {
                console.log(data)
                const dataTicket = data?.data?.[0]
                if (!dataTicket) {
                    this.utilsService.onError('No se encontró la inspección a editar')
                    return;
                }
                this.setTicketEdit(dataTicket)
            },
            error: (error: any) => {
                console.log(error)
                this.utilsService.onError('No se pudo obtener la información del ticket técnico')
            }
        })


    }

    fetchClients() {
        this.glpiService.getClients().subscribe({
            next: (data: any) => {
                this.clientsOptions = data?.data;
                if (this.ticketIdEdit) {
                    console.log('modo edit')
                    this.loadTicket()
                } else if (this.workItemId) {
                    this.loadWorkItem()
                }else{
                    console.log('modo new')
                }
            },
            error: (error: any) => {
                console.error('Error fetching clients:', error);
                this.utilsService.onError('Error al obtener los clientes. Por favor, inténtelo de nuevo más tarde.');
            }
        });
    }

    changeClient(value: any) {
        this.ubicationsOptions = [];
        const client = typeof value === 'object'
            ? value
            : this.clientsOptions.find(x => String(x.id_client) === String(value));

        if (client?.id_client) {
            this.ticketForm.patchValue({
                client_id: client.id_client,
                client_name: client.name
            })
            this.glpiService.getLocationsClient(client.id_client).subscribe({
                next: (data: any) => {
                    this.ubicationsOptions = data?.data;
                    const currentUbicationId = this.ticketForm.get('ubication_id')?.value;                    
                    if (currentUbicationId) {
                        const ubication = this.ubicationsOptions.find(x => String(x.id_location) === String(currentUbicationId));
                        if (ubication) {
                            this.changeUbication(ubication);
                        }
                    }
                },
                error: (error: any) => {
                    console.error('Error fetching locations:', error);
                    this.utilsService.onError('Error al obtener las ubicaciones. Por favor, inténtelo de nuevo más tarde.');
                }
            });
        }
    }

    changeUbication(value: any) {
        const ubication = typeof value === 'object'
            ? value
            : this.ubicationsOptions.find(x => String(x.id_location) === String(value));

        this.ticketForm.patchValue({
            ubication_id: ubication?.id_location,
            ubication_name: ubication?.name
        })
    }

    saveTicket() {
        if (this.ticketForm.valid) {
            const { start_date, end_date } = this.ticketForm.value;
            if (this.isSupport && end_date < start_date) {
                this.utilsService.onError('La fecha fin no puede ser anterior a la fecha inicio');
                return;
            }
            const ticketData = {
                ...this.ticketForm.value,
                // Se envía en null la fecha que no corresponde al tipo
                commitment_date: this.isSupport ? null : this.ticketForm.value.commitment_date,
                start_date: this.isSupport ? start_date : null,
                end_date: this.isSupport ? end_date : null,
                // La Inspección asigna su personal técnico al crear el proyecto
                assigned_technicians: this.isSupport ? this.ticketForm.value.assigned_technicians : [],
                user: this.user_session?.user,
                // Vínculo con el trabajo: el API valida los permisos con el rol de la sesión
                ...(this.workItemId && !this.ticketIdEdit ? {
                    work_item_id: this.workItemId,
                    role: this.user_session?.role,
                    user_id: this.user_session?.id_user,
                } : {}),
            };

            console.log('Ticket data to save:', ticketData);

            if (this.ticketIdEdit) {
                this.updateTicket(ticketData);
            }else{
                this.glpiService.saveInspectionTechnical(ticketData, this.documents).subscribe({
                    next: (data: any) => {
                        console.log(data)
                        this.utilsService.onSuccess(`${ticketData.type} registrado exitosamente.`);
                        if (this.workItemId) {
                            // Vuelve al tablero con el detalle del trabajo abierto
                            this.router.navigate(['/trabajos'], { queryParams: { id: this.workItemId } });
                            return;
                        }
                        this.router.navigate([this.isSupport ? '/soportes-asistencias' : '/inspecciones'])
                    },
                    error: (error: any) => {
                        console.log(error)
                        this.utilsService.onError(error?.error?.message ?? 'Error al crear el registro, por favor intente nuevamente');
                    }
                })
            }

        } else {
            this.utilsService.onWarn('Por favor, complete todos los campos requeridos.');
        }   
    }

    updateTicket(data: any) {
        this.glpiService.updateInspectionTechnical(this.ticketIdEdit, data).subscribe({
            next: (data: any) => {
                console.log(data)
                this.utilsService.onSuccess('Ticket actualizado exitosamente.');
                this.router.navigate(['/tickets-tecnicos'])
            },
            error: (error: any) => {
                console.log(error)
                this.utilsService.onError(error?.error?.message ?? 'Error al crear el registro, por favor intente nuevamente');
            }
        })
    }

    /** Precarga cliente, ubicación, título, prioridad y responsable desde el trabajo */
    loadWorkItem(): void {
        this.workItemService.getDetail(this.workItemId!).subscribe({
            next: (workItem) => {
                this.workItem = workItem;
                this.ticketForm.patchValue({
                    client_id: workItem.client_id,
                    client_name: workItem.client_name,
                    ubication_id: workItem.location_id,
                    ubication_name: workItem.location_name,
                    title_ticket: workItem.title,
                    // La inspección usa "Urgente" donde el trabajo usa "Crítica"
                    priority: workItem.priority === 'Crítica' ? 'Urgente' : workItem.priority,
                });
                this.pendingResponsibleId = workItem.assignee_id;
                this.applyPendingResponsible();

                const client = this.clientsOptions.find(x => String(x.id_client) === String(workItem.client_id));
                if (client) {
                    this.changeClient(client);
                }
            },
            error: (error: any) => {
                console.log(error);
                this.workItemId = null;
                this.utilsService.onError(error?.error?.message ?? 'No se pudo obtener el trabajo; el caso se creará sin vincular.');
            }
        });
    }

    /** El responsable del trabajo pasa a la inspección solo si está en la lista de responsables */
    private applyPendingResponsible() {
        const user = this.users_intern.find((item: any) => item.id_user === this.pendingResponsibleId);
        if (user && !this.ticketForm.get('responsible_id')?.value) {
            this.ticketForm.patchValue({ responsible_id: user.id_user, responsible_name: user.fullname ?? '' });
        }
    }

    setTicketEdit(dataTicket: any) {
        const commitmentDate = dataTicket?.commitment_date
            ? new Date(dataTicket.commitment_date)
            : null;

        this.ticketForm.patchValue({
            client_id: dataTicket?.client_id,
            client_name: dataTicket?.client_name,
            ubication_id: dataTicket?.ubication_id,
            ubication_name: dataTicket?.ubication_name ?? dataTicket?.location_name,
            contact: dataTicket?.contact,
            title_ticket: dataTicket?.title_ticket,
            type: dataTicket?.type ?? 'Inspección',
            case_type: dataTicket?.case_type,
            priority: dataTicket?.priority,
            management_status: dataTicket?.management_status,
            // status: dataTicket?.status,
            commitment_date: commitmentDate,
            start_date: dataTicket?.start_date ? new Date(dataTicket.start_date) : null,
            end_date: dataTicket?.end_date ? new Date(dataTicket.end_date) : null,
            assigned_technicians: (dataTicket?.assigned_technicians ?? []).map((technician: any) => technician.id_user),
            responsible_id: dataTicket?.responsible_id,
            responsible_name: dataTicket?.responsible_name,
            // requires_material: dataTicket?.requires_material ?? false,
            requires_monitoring: dataTicket?.requires_monitoring ?? false,
            observations: dataTicket?.observations,
        })

        const client = this.clientsOptions.find(x => String(x.id_client) === String(dataTicket?.client_id));

        if (client) {
            // Carga las ubicaciones del cliente y vuelve a seleccionar ubication_id
            this.changeClient(client);
        }
    }

}
