import { CommonModule } from '@angular/common';
import { Component, inject, Input } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DropdownModule } from 'primeng/dropdown';
import { EditorModule } from 'primeng/editor';
import { ImageModule } from 'primeng/image';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { MultiSelectModule } from 'primeng/multiselect';
import { ToastModule } from 'primeng/toast';
import { catchError, forkJoin, of } from 'rxjs';
import { GlpiService } from 'src/app/services/glpi.service';
import { UtilsService } from 'src/app/services/utils.service';
import { UserService } from 'src/app/services/user.service';
import { ProjectTechnicalService } from 'src/app/services/project-technical.service';
import { DocumentUploadComponent } from '../document-upload/document-upload.component';
import { environment } from 'src/environments/environment.development';

@Component({
    selector: 'app-register-ticket-technical',
    standalone: true,
    imports: [
        CommonModule,
        RouterModule,
        ButtonModule,
        DropdownModule,
        EditorModule,
        ImageModule,
        InputNumberModule,
        InputTextModule,
        InputTextareaModule,
        MultiSelectModule,
        ToastModule,
        FormsModule,
        ReactiveFormsModule,
        DocumentUploadComponent
    ],
    templateUrl: './register-ticket-technical.component.html',
    styleUrls: ['./register-ticket-technical.component.sass']
})
export class RegisterTicketTechnicalComponent {
    @Input() ticketIdEdit: number;

    private glpiService = inject(GlpiService);
    private utilsService = inject(UtilsService);
    private userService = inject(UserService);
    private readonly projectTechnicalService = inject(ProjectTechnicalService);

    ticketForm: FormGroup;

    user_session: any;

    materialsOptions: any[] = [];
    selectedMaterials: any[] = [];
    materialSelected: any = null;
    materialQuantity: number | null = null;
    isNewMaterial = false;
    newMaterialName = '';
    newMaterialDescription = '';
    documents: File[] = [];

    ticketDetails: any = null;
    codeManagement: string | null = null;
    loadingTicket = false;

    readonly ticket = `#${this.route.snapshot.paramMap.get('inspection_id') ?? 'N/A'}`;

    /**
     * Registro técnico de campo de un Soporte / Asistencia (record_technical,
     * ruta /editar-registro-tecnico/:inspection_id/:id_management_technical).
     * Agrega vehículo, estado y personal técnico; el personal sale de los
     * técnicos asignados al caso.
     */
    isFieldRecord = false;
    technicianOptions: { id_user: string; label: string }[] = [];
    readonly recordStatusOptions = ['Completado', 'Incompleto'];
    /** Mismas reglas que /register-technical: no se edita si el caso está aprobado o salió de Técnica. */
    fieldRecordLocked = false;
    /** Imágenes ya guardadas del registro de campo (rutas /uploads/technical/...). */
    currentImages: string[] = [];

    imageUrl(path: string): string {
        return environment.apiTicket + (path.startsWith('/') ? path : `/${path}`);
    }

    get backRoute(): string {
        return this.isFieldRecord ? '/soportes-asistencias' : '/tickets-tecnicos';
    }


    constructor(private fb: FormBuilder, private route: ActivatedRoute, private router: Router) {
        this.ticketForm = this.fb.group({
            inspection_id: [null, Validators.required],
            description: [''],
            vehicle: [''],
            record_status: [null],
            technical_staff: [[]],
        });
    }

    ngOnInit() {
        this.user_session = this.userService.getDataSession();

        const inspectionId = this.route.snapshot.paramMap.get('inspection_id');
        const managementId = this.route.snapshot.paramMap.get('id_management_technical');
        if (inspectionId) {
            const ticketIdRouteParam = parseInt(inspectionId, 10);
            this.ticketForm.patchValue({
                inspection_id: ticketIdRouteParam,
            })
            this.getDetailTicket(ticketIdRouteParam, managementId ? parseInt(managementId, 10) : null);
        }
    }

    // Busca la inspección de la ruta; si ya tiene registro técnico (technical_id) se carga para editarlo.
    // El catálogo se carga a la par para mostrar el nombre de cada material.
    getDetailTicket(inspectionId: number, managementId: number | null = null): void {
        this.loadingTicket = true;
        forkJoin({
            materials: this.projectTechnicalService.getMaterials().pipe(
                catchError((error: any) => {
                    console.error('Error fetching materials:', error);
                    this.utilsService.onError('Error al obtener los materiales. Por favor, inténtelo de nuevo más tarde.');
                    return of({ data: [] });
                })
            ),
            inspection: this.glpiService.getInspectionTechnical({ id_inspection: inspectionId }),
        }).subscribe({
            next: ({ materials, inspection }: any) => {
                this.materialsOptions = materials?.data ?? [];
                this.ticketDetails = inspection?.data?.[0] || {};

                if (managementId != null) {
                    this.loadingTicket = false;
                    this.loadFieldRecord(managementId);
                    return;
                }

                const technicalId = this.ticketDetails?.technical_id;
                if (!technicalId) {
                    this.loadingTicket = false;
                    return;
                }

                this.ticketIdEdit = technicalId;
                this.loadTechnicalRegister(technicalId);
            },
            error: (error: any) => {
                console.error('Error fetching ticket details:', error);
                this.loadingTicket = false;
                this.utilsService.onError('Error al obtener los detalles del ticket, por favor inténtelo de nuevo más tarde.');
            }
        });
    }

    loadTechnicalRegister(technicalId: number): void {
        this.glpiService.getTicketsTechnical({ ticket_technical_id: technicalId }).subscribe({
            next: (response: any) => {
                this.loadingTicket = false;
                const register = response?.data?.[0];

                if (!register) {
                    this.utilsService.onError('No se encontró el registro técnico');
                    return;
                }

                this.setTicketEdit(register);
            },
            error: (error: any) => {
                console.error('Error fetching technical register:', error);
                this.loadingTicket = false;
                this.utilsService.onError('No se pudo obtener la información del registro técnico');
            }
        });
    }

    /** Carga un registro de campo desde record_technical de la inspección. */
    loadFieldRecord(managementId: number): void {
        const record = (this.ticketDetails?.record_technical ?? []).find(
            (x: any) => x.id_management_technical === managementId
        );
        if (!record) {
            this.utilsService.onError('No se encontró el registro técnico');
            return;
        }

        this.isFieldRecord = true;
        this.ticketIdEdit = managementId;
        this.currentImages = record.images ?? [];
        const area = this.ticketDetails?.management_area;
        this.fieldRecordLocked = this.ticketDetails?.approve_support === true
            || !(area == null || area === 'Técnica');

        const staff: any[] = record.technical_staff ?? [];
        const options = new Map<string, string>();
        for (const tech of this.ticketDetails?.assigned_technicians ?? []) {
            options.set(String(tech.id_user), tech.fullname ?? tech.user ?? 'N/A');
        }
        // El personal ya guardado se mantiene aunque ya no esté asignado al caso
        for (const tech of staff) {
            if (tech.user_tech_id && !options.has(String(tech.user_tech_id))) {
                options.set(String(tech.user_tech_id), tech.name ?? tech.user ?? 'N/A');
            }
        }
        this.technicianOptions = [...options].map(([id_user, label]) => ({ id_user, label }));

        this.setTicketEdit({
            id_inspection: record.inspection_id,
            description: record.resume ?? '',
            code_management: record.code_management,
            materials: (record.materials ?? []).map((x: any) => ({
                id_material: x.id_material,
                material_id: x.id_equipment,
                other: x.other ?? x.material,
                material_description: x.material_description,
                quantity: x.quantity,
            })),
        });
        this.ticketForm.patchValue({
            vehicle: record.vehicle ?? '',
            record_status: record.status ?? null,
            technical_staff: staff.map(x => String(x.user_tech_id)).filter(Boolean),
        });
    }

    addMaterial() {
        const newName = this.newMaterialName.trim();

        if (this.isNewMaterial ? !newName : !this.materialSelected) {
            this.utilsService.onWarn(this.isNewMaterial ? 'Ingrese el nombre del producto.' : 'Seleccione un material.');
            return;
        }

        if (!this.materialQuantity || this.materialQuantity <= 0) {
            this.utilsService.onWarn('Ingrese una cantidad mayor a 0.');
            return;
        }

        if (this.isNewMaterial) {
            this.selectedMaterials.push({
                is_new: true,
                product: newName,
                description: this.newMaterialDescription.trim(),
                quantity: this.materialQuantity
            });

            this.newMaterialName = '';
            this.newMaterialDescription = '';
            this.materialQuantity = null;
            return;
        }

        const existing = this.selectedMaterials.find(x => !x.is_new && x.id_equipment === this.materialSelected.id_equipment);

        if (existing) {
            existing.quantity = (existing.quantity ?? 0) + this.materialQuantity;
        } else {
            this.selectedMaterials.push({
                id_equipment: this.materialSelected.id_equipment,
                product: this.materialSelected.product,
                provider: this.materialSelected.provider,
                unit: this.materialSelected.unit,
                quantity: this.materialQuantity
            });
        }

        this.materialSelected = null;
        this.materialQuantity = null;
    }

    removeMaterial(index: number) {
        this.selectedMaterials.splice(index, 1);
    }

    saveTicket() {
        if (this.ticketForm.invalid) {
            this.utilsService.onWarn('Por favor, complete todos los campos requeridos.');
            return;
        }

        if (!this.selectedMaterials.length && !this.ticketForm.value.description) {
            this.utilsService.onWarn('Agregue al menos un material o una descripción.');
            return;
        }

        if (this.selectedMaterials.some(x => !x.quantity || x.quantity <= 0)) {
            this.utilsService.onWarn('La cantidad de cada material debe ser mayor a 0.');
            return;
        }

        if (this.isFieldRecord && this.fieldRecordLocked) {
            this.utilsService.onWarn('El caso ya está aprobado o fuera de Técnica; no se puede editar el registro.');
            return;
        }

        const { vehicle, record_status, technical_staff, ...formValue } = this.ticketForm.value;
        const ticketData = {
            ...formValue,
            // Solo los registros de campo de Soportes / Asistencias
            ...(this.isFieldRecord ? { vehicle: vehicle || null, record_status, technical_staff } : {}),
            // id_material conserva el material guardado y el pendiente de creación que tenga asociado
            materials: this.selectedMaterials.map(x => x.is_new
                ? {
                    id_material: x.id_material ?? null,
                    material_id: null,
                    other: x.product,
                    material_description: x.description || null,
                    quantity: x.quantity
                }
                : {
                    id_material: x.id_material ?? null,
                    material_id: x.id_equipment,
                    other: null,
                    material_description: null,
                    quantity: x.quantity
                }),
            user: this.user_session?.user
        };

        if (this.ticketIdEdit) {
            this.updateTicket({ ...ticketData, id_management_technical: this.ticketIdEdit });
        } else {
            this.glpiService.saveTicketTechnical(ticketData, this.documents).subscribe({
                next: () => {
                    this.utilsService.onSuccess('Ticket registrado exitosamente.');
                    this.router.navigate(['/tickets-tecnicos'])
                },
                error: (error: any) => {
                    console.log(error)
                    this.utilsService.onError(error?.error?.message ?? 'Error al crear el registro, por favor intente nuevamente');
                }
            })
        }
    }

    updateTicket(data: any) {
        this.glpiService.updateTicketTechnical(data, this.documents).subscribe({
            next: () => {
                this.utilsService.onSuccess(this.isFieldRecord ? 'Registro actualizado exitosamente.' : 'Ticket actualizado exitosamente.');
                this.router.navigate([this.backRoute])
            },
            error: (error: any) => {
                console.log(error)
                this.utilsService.onError(error?.error?.message ?? 'Error al actualizar el registro, por favor intente nuevamente');
            }
        })
    }

    setTicketEdit(dataTicket: any) {
        this.ticketForm.patchValue({
            inspection_id: dataTicket?.id_inspection ?? this.ticketForm.value.inspection_id,
            description: dataTicket?.description ?? '',
        })

        this.codeManagement = dataTicket?.code_management ?? null;

        this.selectedMaterials = (dataTicket?.materials ?? []).map((x: any) => {
            if (!x.material_id) {
                return {
                    id_material: x.id_material,
                    is_new: true,
                    product: x.other ?? '',
                    description: x.material_description ?? '',
                    quantity: x.quantity
                };
            }

            const material = this.materialsOptions.find(m => m.id_equipment === x.material_id);
            return {
                id_material: x.id_material,
                id_equipment: x.material_id,
                product: material?.product ?? `Material #${x.material_id}`,
                provider: material?.provider,
                unit: material?.unit,
                quantity: x.quantity
            };
        });
    }

}
