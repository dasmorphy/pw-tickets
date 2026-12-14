import { CommonModule } from '@angular/common';
import { Component, inject, Input } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CalendarModule } from 'primeng/calendar';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { DropdownModule } from 'primeng/dropdown';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { GlpiService } from 'src/app/services/glpi.service';
import { ProjectTechnicalService } from 'src/app/services/project-technical.service';
import { UserService } from 'src/app/services/user.service';
import { UtilsService } from 'src/app/services/utils.service';
import { DocumentUploadComponent } from '../document-upload/document-upload.component';
import { MAX_MARGIN_PERCENT, priceFromMargin } from 'src/app/utils/pricing';

/**
 * catalog: material del registro técnico con material_id (solo se edita la cantidad)
 * new:     producto nuevo, del registro técnico o agregado en la proforma (modelo, descripción y precios manuales)
 * added:   ítem agregado desde la proforma eligiendo un material del catálogo
 * bundle:  "Materiales varios": agrupa varios materiales en un solo ítem de cantidad 1; cada componente
 *          es del catálogo ('added') o un producto nuevo ('new', propio o del registro técnico).
 *          Sus precios son la suma de los componentes y solo se editan desde el modal
 * labor:   "Mano de obra": modelo M/V y cantidad 1 fijos; descripción, precio base y ganancia manuales
 */
type ProformaItemKind = 'catalog' | 'new' | 'added' | 'bundle' | 'labor';

// Producto nuevo del registro técnico (sin material_id): se puede cotizar como ítem o dentro de materiales varios
interface TechnicalNewProduct {
    id_material: number;
    description: string;
    quantity: number | null;
}

interface ProformaItem {
    kind: ProformaItemKind;
    // Solo en 'bundle': materiales que componen el ítem
    components?: ProformaItem[];
    material_id: number | null;
    // Material del registro técnico del que proviene la línea (producto nuevo o del catálogo).
    // En 'new' vincula su pendiente; el backend lo usa para aplicar los cambios del técnico
    material_tech_ticket_id?: number | null;
    model: string;
    checked_item?: boolean;
    // Solo en 'bundle' creado con "Agrupar ítems" (no se guarda): ítems originales y su
    // posición en la proforma antes de agrupar, para poder desagrupar
    groupedFrom?: { item: ProformaItem; index: number }[];
    description: string;
    quantity: number | null;
    base_price: number | null;
    // Fracción: 0.3 = 30 %
    profit_margin: number | null;
    profit_margin_dollar: number | null;
    price: number | null;
}

@Component({
    selector: 'app-register-ticket-commercial',
    standalone: true,
    imports: [
        CommonModule,
        RouterModule,
        ButtonModule,
        CalendarModule,
        CheckboxModule,
        DialogModule,
        DropdownModule,
        InputNumberModule,
        InputTextModule,
        InputTextareaModule,
        ToastModule,
        TooltipModule,
        FormsModule,
        ReactiveFormsModule,
        DocumentUploadComponent,
    ],
    templateUrl: './register-ticket-commercial.component.html',
    styleUrls: ['./register-ticket-commercial.component.sass']
})
export class RegisterTicketCommercialComponent {
    @Input() ticketIdEdit: number;

    private glpiService = inject(GlpiService);
    private utilsService = inject(UtilsService);
    private userService = inject(UserService);
    private projectTechnicalService = inject(ProjectTechnicalService);

    ticketForm: FormGroup;

    usersCommercial: any[] = []
    origins: any = [];
    solutionTypes: any = [];
    status: any = [];
    readonly nextActions = ['Solicitar reunión con cliente', 'En revisión por cliente'];
    readonly actionOwners = ['Asesor', 'Área técnica', 'Contabilidad'];

    readonly ivaRate = 0.15;
    readonly proformaDate = new Date();
    // Empresa del cliente de la inspección; se envía como client_company de la proforma
    clientCompanyId: number | null = null;
    proformaItems: ProformaItem[] = [];
    // Proforma del ticket en edición, pendiente de aplicar hasta que cargue el catálogo
    private savedQuotation: any = null;
    // Cambios del técnico en los materiales (registro devuelto a Técnica); el backend los
    // aplica a la proforma al volver a aprobar el registro técnico
    technicalChanges: any[] = [];
    loadingMaterials = false;
    catalogMaterials: any[] = [];
    loadingCatalog = false;

    // Productos nuevos del registro técnico, para poder agregarlos a materiales varios
    technicalNewProducts: TechnicalNewProduct[] = [];
    // Los que se pueden agregar al borrador de materiales varios (ver refreshTechnicalOptions)
    technicalOptions: (TechnicalNewProduct & { inProforma: boolean })[] = [];
    // Los que se pueden agregar como ítem de la proforma: aún no están en ninguna línea.
    // Vincularlos evita que al aprobar se cree otro pendiente para el mismo producto
    itemTechnicalOptions: TechnicalNewProduct[] = [];

    // Modal de materiales varios: se edita una copia y se aplica al confirmar
    bundleDialogVisible = false;
    bundleDraft: ProformaItem[] = [];
    private bundleEditIndex: number | null = null;

    // Modo "Agrupar ítems": se eligen ítems de la proforma para convertirlos en materiales varios.
    // La selección no se guarda (no es checked_item)
    groupMode = false;
    groupSelection = new Set<ProformaItem>();
    // Al agrupar: componente del borrador → ítem de la proforma del que salió. Solo se quitan
    // de la proforma los que siguen en el borrador al confirmar
    private groupSources = new Map<ProformaItem, ProformaItem>();
    // Ítem recién creado, se resalta unos segundos
    highlightedItems = new Set<ProformaItem>();
    private highlightTimer: any = null;
    readonly minGroupItems = 2;

    user_session: any;
    documents: File[] = [];

    constructor(private fb: FormBuilder, private route: ActivatedRoute, private router: Router) {
        this.ticketForm = this.fb.group({
            origin_id: ['', Validators.required],
            type_solution_id: ['', Validators.required],
            status_id: ['', Validators.required],
            probability_closing: [null],
            // closing_date: [null],
            next_action: [null],
            inspection_id: [null, Validators.required],
            // nextActionOwner: ['', Validators.required],
            // requires_technical: [false],
            // requires_material: [false],
            // scheduled_start_date: [null],
            contract_received: [false],
            observations: [null],
            reason_loss: [null],
            // Datos de solo lectura: se completan desde la inspección
            proforma: this.fb.group({
                ruc: [''],
                client: [''],
                requested_by: [''],
                project: [''],
                salesCodeSelected: [null]
            }),
            // Condiciones comerciales de la proforma; se envían dentro de sale_quotation
            quotation_terms: this.fb.group({
                delivery_time: [null],
                payment_terms: [null],
                validity_days: [null],
            })
        });
    }


    ngOnInit() {
        this.user_session = this.userService.getDataSession();
        const ticketId = this.route.snapshot.paramMap.get('inspection_id');
        if (ticketId) {
            const inspectionId = parseInt(ticketId, 10);
            this.ticketForm.patchValue({
                inspection_id: inspectionId,
                // responsible
            })
            this.fetchInspection(inspectionId);
            // Al editar, los ítems salen de la proforma guardada (ver loadTicket)
            this.fetchInspectionMaterials(inspectionId, !this.ticketIdEdit);
            if (this.ticketIdEdit) {
                this.fetchTechnicalChanges(inspectionId);
            }
        }
        this.fetchOrigin();
        this.fetchStatus();
        this.fetchTypeSolution();
        this.fetchCatalog();

        if (this.ticketIdEdit) {
            this.loadTicket()
        }
    }

    get proformaForm(): FormGroup {
        return this.ticketForm.get('proforma') as FormGroup;
    }

    get quotationTermsForm(): FormGroup {
        return this.ticketForm.get('quotation_terms') as FormGroup;
    }

    get subtotal(): number {
        return this.round(this.proformaItems.reduce((sum, item) => sum + this.itemTotal(item), 0));
    }

    get iva(): number {
        return this.round(this.subtotal * this.ivaRate);
    }

    get total(): number {
        return this.round(this.subtotal + this.iva);
    }

    itemTotal(item: ProformaItem): number {
        return this.round((item.quantity ?? 0) * (item.price ?? 0));
    }

    readonly maxMarginPercent = MAX_MARGIN_PERCENT;

    marginPercent(item: ProformaItem): number | null {
        return item.profit_margin != null ? this.round(item.profit_margin * 100) : null;
    }

    // Los precios llegan precargados del catálogo y se pueden ajustar.
    // La ganancia en $ es informativa: se recalcula con el precio base y el %.
    onBasePriceChange(item: ProformaItem, basePrice: number | null): void {
        item.base_price = basePrice;
        this.recalculatePrices(item);
    }

    onMarginPercentChange(item: ProformaItem, percent: number | null): void {
        item.profit_margin = percent != null ? this.round(percent / 100, 4) : null;
        this.recalculatePrices(item);
    }

    private recalculatePrices(item: ProformaItem): void {
        if (item.base_price == null) {
            item.profit_margin_dollar = null;
            item.price = null;
            return;
        }
        // Margen sobre la venta: PVP = costo / (1 - %)
        const { price, profit_margin_dollar } = priceFromMargin(item.base_price, item.profit_margin);
        item.profit_margin_dollar = profit_margin_dollar;
        item.price = price;
    }

    private round(value: number, decimals = 2): number {
        const factor = 10 ** decimals;
        return Math.round((value + Number.EPSILON) * factor) / factor;
    }

    getUsersCommercial(sales_user?: string): void {
        this.userService.getUsers({
            roles: ['asesor_ventas', 'jefe_comercial']
        }).subscribe({
            next: (data: any) => {
                if (sales_user) {
                    const user_commercial = data?.data?.find((user: any) => user.user == sales_user)
                    const code_seller = user_commercial?.attributes?.sales_consultant_code
                    this.proformaForm.patchValue({salesCodeSelected: code_seller })
                }else{
                    this.usersCommercial = (data?.data ?? []).map((user: any) => ({
                        label: `${user.attributes?.fullname ?? ''} - ${user.attributes?.sales_consultant_code ?? ''}`,
                        value: user.attributes?.sales_consultant_code
                    }));
                }
            },
            error: (error: any) => {
                console.log(error)
            }
        })
    }


    loadTicket(): void {
        this.glpiService.getTicketsCommercial({'ticket_commercial_id': this.ticketIdEdit}).subscribe({
            next: (data: any) => {
                const dataTicket = data?.data?.[0]
                this.setTicketEdit(dataTicket)
                if (dataTicket?.sale_quotation) {
                    this.savedQuotation = dataTicket.sale_quotation;
                    this.quotationTermsForm.patchValue({
                        delivery_time: dataTicket.sale_quotation.delivery_time ?? null,
                        payment_terms: dataTicket.sale_quotation.payment_terms ?? null,
                        validity_days: dataTicket.sale_quotation.validity_days ?? null,
                    });
                    this.applySavedQuotation();
                } else if (this.ticketForm.value.inspection_id) {
                    // Tickets registrados antes de guardar la proforma: se parte del registro técnico
                    this.fetchInspectionMaterials(this.ticketForm.value.inspection_id);
                }
            },
            error: (error: any) => {
                console.log(error)
                this.utilsService.onError('No se pudo obtener la información del ticket comercial')
            }
        })
    }

    setTicketEdit(dataTicket: any) {
        this.ticketForm.patchValue({
            origin_id: dataTicket?.origin_id,
            type_solution_id: dataTicket?.type_solution_id,
            status_id: dataTicket?.status_id,
            probability_closing: dataTicket?.probability_closing,
            // closing_date: dataTicket?.closing_date,
            next_action: dataTicket?.next_action,
            // scheduled_start_date: dataTicket?.scheduled_start_date,
            requires_technical: dataTicket?.requires_technical,
            requires_material: dataTicket?.requires_material,
            contract_received: dataTicket?.contract_received,
            reason_loss: dataTicket?.reason_loss,
            observations: dataTicket?.observations,
        })
    }

    // Los ítems guardados solo traen material_id: el modelo y la descripción salen del catálogo,
    // por eso se espera a que termine de cargar antes de armar la proforma
    private applySavedQuotation(): void {
        if (!this.savedQuotation || this.loadingCatalog) {
            return;
        }
        this.proformaItems = (this.savedQuotation.items ?? []).map((item: any) => this.fromSavedItem(item));
        this.refreshItemTechnicalOptions();
        this.savedQuotation = null;
    }

    private fromSavedItem(saved: any): ProformaItem {
        if (saved.is_bundle) {
            const bundle = this.buildBundleItem(
                (saved.components ?? []).map((component: any) => component.is_new
                    ? {
                        ...this.fromSavedPrices('new', component),
                        material_tech_ticket_id: component.material_tech_ticket_id ?? null,
                        model: component.model ?? '',
                        description: component.description ?? '',
                    }
                    : this.fromSavedPrices('added', component))
            );
            return { ...bundle, checked_item: saved.checked_item };
        }
        if (saved.is_labor || saved.is_new) {
            return {
                ...this.fromSavedPrices(saved.is_labor ? 'labor' : 'new', saved),
                material_tech_ticket_id: saved.material_tech_ticket_id ?? null,
                model: saved.model ?? (saved.is_labor ? 'M/V' : ''),
                description: saved.description ?? '',
            };
        }
        return this.fromSavedPrices('added', saved);
    }

    private fromSavedPrices(kind: ProformaItemKind, saved: any): ProformaItem {
        const equipment = this.catalogMaterials.find(material => material.id_equipment === saved.material_id);
        const basePrice = saved.base_price ?? null;
        const profitDollar = saved.profit_margin_dollar ?? null;
        return {
            kind,
            material_id: saved.material_id ?? null,
            material_tech_ticket_id: saved.material_tech_ticket_id ?? null,
            model: equipment?.model ?? '',
            description: equipment?.product ?? '',
            quantity: saved.quantity ?? null,
            base_price: basePrice,
            profit_margin: saved.profit_margin ?? null,
            checked_item: saved.checked_item,
            profit_margin_dollar: profitDollar,
            price: basePrice != null ? this.round(basePrice + (profitDollar ?? 0)) : null,
        };
    }

    fetchOrigin() {
        this.glpiService.getCommercialOrigin().subscribe({
            next: (data: any) => {
                this.origins = data?.data;
            },
            error: (error: any) => {
                console.log(error);
                this.utilsService.onError('No se pudo obtener los origenes, por favor intente nuevamente')
            }
        })
    }

    fetchStatus() {
        this.glpiService.getCommercialStatus().subscribe({
            next: (data: any) => {
                // "Devuelto a Técnica" (9) solo se pone con la opción Devolver a Técnica;
                // el backend rechaza POST/PUT /register-commercial con status_id 9
                this.status = (data?.data ?? []).filter((status: any) => status.id_status !== 9);
            },
            error: (error: any) => {
                console.log(error);
                this.utilsService.onError('No se pudo obtener los estados, por favor intente nuevamente')
            }
        })
    }

    fetchTypeSolution() {
        this.glpiService.getCommercialTypeSolution().subscribe({
            next: (data: any) => {
                this.solutionTypes = data?.data;
            },
            error: (error: any) => {
                console.log(error);
                this.utilsService.onError('No se pudo obtener las soluciones, por favor intente nuevamente')
            }
        })
    }

    fetchInspection(inspectionId: number) {
        this.glpiService.getInspectionTechnical({ id_inspection: inspectionId }).subscribe({
            next: (data: any) => {
                const inspection = data?.data?.[0];
                this.clientCompanyId = inspection?.client_company_id ?? null;
                this.proformaForm.patchValue({
                    client: inspection?.company_name ?? '',
                    project: inspection?.title_ticket ?? '',
                    requested_by: inspection?.contact ?? '',
                    ruc: inspection?.identity ?? '',
                });
                if (!this.user_session?.attributes?.sales_consultant_code) {
                    this.getUsersCommercial(inspection?.sales_user);
                }
            },
            error: (error: any) => {
                console.log(error);
                this.utilsService.onError('No se pudo obtener la información de la inspección');
            }
        })
    }

    fetchTechnicalChanges(inspectionId: number) {
        this.glpiService.getTechnicalMaterialChanges(inspectionId).subscribe({
            next: (data: any) => this.technicalChanges = data?.data ?? [],
            error: (error: any) => console.log(error),
        });
    }

    technicalChangeDetail(change: any): string {
        const describe = (description: string | null, quantity: number | null) =>
            `${description || 'Material'} (cantidad ${quantity ?? '—'})`;
        switch (change?.action) {
            case 'Agregado':
                return `Agregó ${describe(change.description, change.quantity)}`;
            case 'Eliminado':
                return `Quitó ${describe(change.previous_description, change.previous_quantity)}`;
            default:
                return change.previous_material_id !== change.material_id
                    || change.previous_description !== change.description
                    ? `Cambió ${describe(change.previous_description, change.previous_quantity)} por ${describe(change.description, change.quantity)}`
                    : `Cambió la cantidad de ${change.description || 'Material'} de ${change.previous_quantity} a ${change.quantity}`;
        }
    }

    fetchInspectionMaterials(inspectionId: number, buildItems = true) {
        this.loadingMaterials = buildItems;
        this.glpiService.getInspectionMaterials(inspectionId).subscribe({
            next: (data: any) => {
                const materials = data?.data ?? [];
                this.technicalNewProducts = materials
                    .filter((material: any) => !material?.equipment && material?.id_material)
                    .map((material: any) => ({
                        id_material: material.id_material,
                        description: this.technicalDescription(material),
                        quantity: material?.quantity ?? null,
                    }));
                if (buildItems) {
                    this.proformaItems = materials.map((material: any) => this.toProformaItem(material));
                }
                this.refreshItemTechnicalOptions();
                this.loadingMaterials = false;
            },
            error: (error: any) => {
                console.log(error);
                this.loadingMaterials = false;
                this.utilsService.onError('No se pudo obtener los materiales del registro técnico');
            }
        })
    }

    fetchCatalog() {
        this.loadingCatalog = true;
        this.projectTechnicalService.getMaterials().subscribe({
            next: (data: any) => {
                this.catalogMaterials = data?.data ?? [];
                this.loadingCatalog = false;
                this.applySavedQuotation();
            },
            error: (error: any) => {
                console.log(error);
                this.loadingCatalog = false;
                this.applySavedQuotation();
                this.utilsService.onError('No se pudo obtener el catálogo de materiales');
            }
        })
    }

    private toProformaItem(material: any): ProformaItem {
        const equipment = material?.equipment;

        // Los productos nuevos del registro técnico no tienen material_id: los precios se ingresan manualmente
        if (!equipment) {
            return {
                kind: 'new',
                material_id: null,
                material_tech_ticket_id: material?.id_material ?? null,
                model: '',
                description: this.technicalDescription(material),
                quantity: material?.quantity ?? null,
                base_price: null,
                profit_margin: null,
                profit_margin_dollar: null,
                price: null,
            };
        }

        return {
            kind: 'catalog',
            material_id: material.material_id,
            material_tech_ticket_id: material?.id_material ?? null,
            ...this.pricesFromEquipment(equipment),
            quantity: material?.quantity ?? null,
        };
    }

    private technicalDescription(material: any): string {
        return [material?.other, material?.material_description].filter(Boolean).join(' - ');
    }

    private pricesFromEquipment(equipment: any) {
        const basePrice = equipment?.base_price ?? null;
        const margin = equipment?.profit_margin ?? null;
        // Se recalcula con el costo y el margen (PVP = costo / (1 - %))
        const prices = basePrice != null ? priceFromMargin(basePrice, margin) : null;
        return {
            model: equipment?.model ?? '',
            description: equipment?.product ?? '',
            base_price: basePrice,
            profit_margin: margin,
            profit_margin_dollar: prices?.profit_margin_dollar ?? null,
            price: prices?.price ?? null,
        };
    }

    addProformaItem(kind: 'added' | 'new' | 'labor') {
        this.proformaItems.push(this.emptyItem(kind));
    }

    // Agrega como ítem un producto nuevo del registro técnico, vinculado a su material
    addTechnicalProductToItems(idMaterial: number | null) {
        const product = this.itemTechnicalOptions.find(candidate => candidate.id_material === idMaterial);
        if (!product) {
            return;
        }
        this.proformaItems.push({
            ...this.emptyItem('new'),
            material_tech_ticket_id: product.id_material,
            description: product.description,
            quantity: product.quantity ?? 1,
        });
        this.refreshItemTechnicalOptions();
    }

    // Un producto del técnico va en una sola línea: se excluyen los que ya están como
    // ítem o dentro de unos materiales varios
    private refreshItemTechnicalOptions() {
        const used = new Set<number>();
        this.proformaItems.forEach(item => {
            if (item.kind === 'new' && item.material_tech_ticket_id) {
                used.add(item.material_tech_ticket_id);
            }
            item.components?.forEach(component => component.material_tech_ticket_id && used.add(component.material_tech_ticket_id));
        });
        this.itemTechnicalOptions = this.technicalNewProducts.filter(product => !used.has(product.id_material));
    }

    private emptyItem(kind: 'added' | 'new' | 'labor'): ProformaItem {
        return {
            kind,
            material_id: null,
            model: kind === 'labor' ? 'M/V' : '',
            description: '',
            quantity: 1,
            base_price: null,
            profit_margin: null,
            profit_margin_dollar: null,
            price: null,
        };
    }

    get isEditingBundle(): boolean {
        return this.bundleEditIndex != null;
    }

    get bundleDraftTotals() {
        return this.bundleTotals(this.bundleDraft);
    }

    get bundleDraftDescription(): string {
        return this.bundleDescription(this.bundleDraft);
    }

    // ---- Agrupar ítems de la proforma en materiales varios ----

    /** Motivo por el que un ítem no se puede agrupar, o null si se puede. */
    groupBlockReason(item: ProformaItem): string | null {
        if (item.kind === 'labor') return 'La mano de obra no se puede agrupar';
        if (item.kind === 'bundle') return 'Ya es un ítem de materiales varios';
        if (item.kind === 'added' && !item.material_id) return 'Seleccione primero el material';
        return null;
    }

    get groupableItems(): ProformaItem[] {
        return this.proformaItems.filter(item => !this.groupBlockReason(item));
    }

    get groupSelectedCount(): number {
        return this.groupSelection.size;
    }

    get groupSelectedTotal(): number {
        let total = 0;
        this.groupSelection.forEach(item => total += this.itemTotal(item));
        return this.round(total);
    }

    get allGroupableSelected(): boolean {
        const groupable = this.groupableItems;
        return groupable.length > 0 && groupable.every(item => this.groupSelection.has(item));
    }

    get canGroupSelection(): boolean {
        return this.groupSelection.size >= this.minGroupItems;
    }

    startGroupMode() {
        if (this.groupableItems.length < this.minGroupItems) {
            this.utilsService.onWarn(`Necesita al menos ${this.minGroupItems} materiales en la proforma para agruparlos.`);
            return;
        }
        this.groupSelection = new Set();
        this.groupMode = true;
    }

    cancelGroupMode() {
        this.groupMode = false;
        this.groupSelection = new Set();
    }

    isGroupSelected(item: ProformaItem): boolean {
        return this.groupSelection.has(item);
    }

    toggleGroupItem(item: ProformaItem, selected?: boolean) {
        if (!this.groupMode || this.groupBlockReason(item)) return;
        const next = new Set(this.groupSelection);
        const select = selected ?? !next.has(item);
        select ? next.add(item) : next.delete(item);
        this.groupSelection = next;
    }

    toggleAllGroupable(selected: boolean) {
        this.groupSelection = new Set(selected ? this.groupableItems : []);
    }

    /** Abre el modal de materiales varios con los ítems seleccionados, conservando sus precios. */
    groupSelectedItems() {
        if (!this.canGroupSelection) {
            this.utilsService.onWarn(`Seleccione al menos ${this.minGroupItems} materiales para agruparlos.`);
            return;
        }
        // Mismo orden en que aparecen en la proforma
        const selected = this.proformaItems.filter(item => this.groupSelection.has(item));
        this.groupSources = new Map();
        this.bundleEditIndex = null;
        this.bundleDraft = selected.map(item => {
            // Dentro de materiales varios un material del técnico con catálogo se cotiza como 'added'
            const component: ProformaItem = {
                ...item,
                kind: item.kind === 'new' ? 'new' : 'added',
                components: undefined,
                checked_item: undefined,
            };
            this.groupSources.set(component, item);
            return component;
        });
        this.refreshTechnicalOptions();
        this.bundleDialogVisible = true;
    }

    /** El borrador del modal viene de "Agrupar ítems". */
    get isGroupingBundle(): boolean {
        return this.groupSources.size > 0;
    }

    /** Componente del borrador que salió de un ítem de la proforma. */
    isGroupedComponent(component: ProformaItem): boolean {
        return this.groupSources.has(component);
    }

    private highlightItems(items: ProformaItem[]) {
        clearTimeout(this.highlightTimer);
        this.highlightedItems = new Set(items);
        this.highlightTimer = setTimeout(() => this.highlightedItems = new Set(), 2600);
    }

    isHighlighted(item: ProformaItem): boolean {
        return this.highlightedItems.has(item);
    }

    canUngroup(item: ProformaItem): boolean {
        return item.kind === 'bundle' && !!item.groupedFrom?.length;
    }

    /**
     * Deshace una agrupación: quita el ítem de materiales varios y devuelve los ítems
     * originales, tal como estaban antes de agrupar, a sus posiciones originales.
     */
    ungroupBundle(index: number) {
        const bundle = this.proformaItems[index];
        if (!bundle || !this.canUngroup(bundle)) return;

        const items = this.proformaItems.filter((_, i) => i !== index);
        const originals = [...bundle.groupedFrom!].sort((a, b) => a.index - b.index);
        originals.forEach(({ item, index: original }) => items.splice(Math.min(original, items.length), 0, item));
        this.proformaItems = items;
        this.refreshItemTechnicalOptions();
        this.highlightItems(originals.map(({ item }) => item));
        this.utilsService.onSuccess(`Se restauraron ${originals.length} ítems de la proforma.`, 3500, 'Ítems desagrupados');
    }

    openBundleDialog(index: number | null = null) {
        this.groupSources = new Map();
        this.bundleEditIndex = index;
        const components = index != null ? this.proformaItems[index]?.components ?? [] : [];
        this.bundleDraft = components.length
            ? components.map(component => ({ ...component }))
            : [this.emptyItem('added')];
        this.refreshTechnicalOptions();
        this.bundleDialogVisible = true;
    }

    closeBundleDialog() {
        this.bundleDialogVisible = false;
    }

    onBundleDialogHide() {
        this.bundleDraft = [];
        this.bundleEditIndex = null;
        // Si se canceló la agrupación, se vuelve a la selección para ajustarla
        this.groupSources = new Map();
    }

    addBundleMaterial(kind: 'added' | 'new' = 'added') {
        this.bundleDraft.push(this.emptyItem(kind));
    }

    // Productos del técnico que aún no están en otros materiales varios ni en este borrador.
    // Los que están como ítem suelto se pueden elegir: al aplicar se mueven al grupo.
    private refreshTechnicalOptions() {
        const usedInBundles = new Set<number>();
        this.proformaItems.forEach((item, index) => {
            if (item.kind === 'bundle' && index !== this.bundleEditIndex) {
                item.components?.forEach(component => component.material_tech_ticket_id && usedInBundles.add(component.material_tech_ticket_id));
            }
        });
        this.bundleDraft.forEach(component => component.material_tech_ticket_id && usedInBundles.add(component.material_tech_ticket_id));
        const standalone = new Set(this.proformaItems
            .filter(item => item.kind === 'new' && item.material_tech_ticket_id)
            .map(item => item.material_tech_ticket_id));
        this.technicalOptions = this.technicalNewProducts
            .filter(product => !usedInBundles.has(product.id_material))
            .map(product => ({ ...product, inProforma: standalone.has(product.id_material) }));
    }

    addTechnicalProductToBundle(idMaterial: number | null) {
        const product = this.technicalNewProducts.find(candidate => candidate.id_material === idMaterial);
        if (!product) {
            return;
        }
        // Si ya estaba como ítem suelto se conservan los precios que el comercial ingresó
        const standalone = this.proformaItems.find(item => item.kind === 'new' && item.material_tech_ticket_id === product.id_material);
        this.bundleDraft.push(standalone
            ? { ...standalone, components: undefined }
            : {
                ...this.emptyItem('new'),
                material_tech_ticket_id: product.id_material,
                description: product.description,
                quantity: product.quantity ?? 1,
            });
        this.refreshTechnicalOptions();
    }

    removeBundleMaterial(index: number) {
        this.bundleDraft.splice(index, 1);
        this.refreshTechnicalOptions();
    }

    applyBundle() {
        const error = this.validateBundleDraft();
        if (error) {
            this.utilsService.onWarn(error);
            return;
        }

        const bundle = this.buildBundleItem(this.bundleDraft.map(component => ({ ...component })));
        let groupedCount = 0;
        if (this.bundleEditIndex != null) {
            bundle.checked_item = this.proformaItems[this.bundleEditIndex].checked_item;
            // Al editarlo se conserva la opción de desagrupar
            bundle.groupedFrom = this.proformaItems[this.bundleEditIndex].groupedFrom;
            this.proformaItems[this.bundleEditIndex] = bundle;
        } else if (this.isGroupingBundle) {
            // Se quitan los ítems agrupados que siguen en el borrador; el nuevo ítem queda
            // en la posición del primero de ellos
            const grouped = new Set(this.bundleDraft
                .map(component => this.groupSources.get(component))
                .filter((item): item is ProformaItem => !!item));
            groupedCount = grouped.size;
            bundle.groupedFrom = this.proformaItems
                .map((item, index) => ({ item, index }))
                .filter(({ item }) => grouped.has(item));
            const firstIndex = this.proformaItems.findIndex(item => grouped.has(item));
            const remaining = this.proformaItems.filter(item => !grouped.has(item));
            const insertAt = firstIndex < 0
                ? remaining.length
                : this.proformaItems.slice(0, firstIndex).filter(item => !grouped.has(item)).length;
            remaining.splice(insertAt, 0, bundle);
            this.proformaItems = remaining;
        } else {
            this.proformaItems.push(bundle);
        }
        // Un producto del técnico va en una sola línea: si estaba como ítem suelto se mueve al grupo
        const moved = new Set(bundle.components?.map(component => component.material_tech_ticket_id).filter(Boolean));
        this.proformaItems = this.proformaItems.filter(item =>
            !(item.kind === 'new' && item.material_tech_ticket_id && moved.has(item.material_tech_ticket_id)));
        this.refreshItemTechnicalOptions();
        if (groupedCount) {
            this.cancelGroupMode();
            this.highlightItems([bundle]);
            this.utilsService.onSuccess(`Se agruparon ${groupedCount} ítems en materiales varios.`, 3500, 'Ítems agrupados');
        } else if (this.groupMode) {
            // Agrupación confirmada sin ninguno de los seleccionados (se quitaron todos del modal)
            this.cancelGroupMode();
            this.highlightItems([bundle]);
        }
        this.closeBundleDialog();
    }

    // El ítem principal es cantidad 1 y sus precios son la suma de (cantidad × precio) de cada material
    private buildBundleItem(components: ProformaItem[]): ProformaItem {
        const totals = this.bundleTotals(components);
        return {
            kind: 'bundle',
            components,
            material_id: null,
            model: '',
            description: this.bundleDescription(components),
            quantity: 1,
            base_price: totals.base,
            // Margen ponderado sobre la venta: ganancia / PVP
            profit_margin: totals.price ? this.round(totals.margin / totals.price, 4) : 0,
            profit_margin_dollar: totals.margin,
            price: totals.price,
        };
    }

    private bundleTotals(components: ProformaItem[]) {
        const sum = (value: (component: ProformaItem) => number | null) =>
            this.round(components.reduce((acc, component) => acc + (component.quantity ?? 0) * (value(component) ?? 0), 0));
        return {
            base: sum(component => component.base_price),
            margin: sum(component => component.profit_margin_dollar),
            price: this.round(components.reduce((acc, component) => acc + this.itemTotal(component), 0)),
        };
    }

    private bundleDescription(components: ProformaItem[]): string {
        return components
            .filter(component => (component.material_id || component.kind === 'new') && component.description?.trim())
            .map(component => `${component.quantity ?? 0} ${component.description}`)
            .join(', ');
    }

    private validateBundleDraft(): string | null {
        if (!this.bundleDraft.length) {
            return 'Agregue al menos un material.';
        }

        const seen = new Set<number>();
        for (let i = 0; i < this.bundleDraft.length; i++) {
            const component = this.bundleDraft[i];
            if (component.kind === 'new') {
                if (!component.description?.trim()) {
                    return `Ingrese la descripción del producto nuevo de la fila ${i + 1}.`;
                }
            } else {
                if (!component.material_id) {
                    return `Seleccione el material de la fila ${i + 1}.`;
                }
                if (seen.has(component.material_id)) {
                    return `El material "${component.description}" está repetido; ajuste su cantidad en una sola fila.`;
                }
                seen.add(component.material_id);
            }
            if (!component.quantity || component.quantity <= 0) {
                return `Ingrese una cantidad mayor a 0 en la fila ${i + 1}.`;
            }
            if (component.price == null) {
                return `Ingrese el precio base de la fila ${i + 1}.`;
            }
        }

        return null;
    }

    onSelectCatalogMaterial(item: ProformaItem, materialId: number | null) {
        const equipment = this.catalogMaterials.find(material => material.id_equipment === materialId);
        Object.assign(item, {
            // Otro producto ya no es el material del técnico
            material_tech_ticket_id: equipment?.id_equipment === item.material_id
                ? item.material_tech_ticket_id ?? null
                : null,
            material_id: equipment?.id_equipment ?? null,
            ...this.pricesFromEquipment(equipment),
        });
    }

    removeProformaItem(index: number) {
        const [removed] = this.proformaItems.splice(index, 1);
        if (removed && this.groupSelection.has(removed)) {
            this.toggleGroupItem(removed, false);
        }
        // Si era un producto del técnico (o unos materiales varios con alguno), vuelve a estar disponible
        this.refreshItemTechnicalOptions();
    }

    isInvalid(path: string): boolean {
        const control = this.ticketForm.get(path);
        return !!control && control.invalid && (control.touched || control.dirty);
    }

    private validateProformaItems(): string | null {
        if (!this.proformaItems.length) {
            return 'Agregue al menos un ítem a la proforma.';
        }

        for (let i = 0; i < this.proformaItems.length; i++) {
            const item = this.proformaItems[i];
            if (item.kind === 'bundle' && !item.components?.length) {
                return `Agregue los materiales del ítem ${i + 1}.`;
            }
            if (item.kind === 'added' && !item.material_id) {
                return `Seleccione el material del ítem ${i + 1}.`;
            }
            if (!item.description?.trim()) {
                return `Ingrese la descripción del ítem ${i + 1}.`;
            }
            if (!item.quantity || item.quantity <= 0) {
                return `Ingrese una cantidad mayor a 0 en el ítem ${i + 1}.`;
            }
            if (item.price == null) {
                return `Ingrese el precio base del ítem ${i + 1}.`;
            }
        }

        return null;
    }

    saveTicket() {
        if (this.ticketForm.invalid) {
            this.ticketForm.markAllAsTouched();
            this.utilsService.onWarn('Por favor, complete todos los campos requeridos.');
            return;
        }

        const itemsError = this.validateProformaItems();
        if (itemsError) {
            this.utilsService.onWarn(itemsError);
            return;
        }

        // proforma son datos de solo lectura de la inspección: no se envían
        const { proforma, quotation_terms, ...ticketValues } = this.ticketForm.value;
        const ticketData = {
            ...ticketValues,
            sales_code: this.user_session?.attributes?.sales_consultant_code ?? proforma.salesCodeSelected ?? null,
            quoted_amount: this.total,
            sale_quotation: {
                client_company: this.clientCompanyId,
                items: this.proformaItems.map((item, index) => ({
                    item: index + 1,
                    material_id: item.material_id,
                    checked_item: item.checked_item ?? false,
                    quantity: item.quantity,
                    base_price: item.base_price,
                    profit_margin: item.profit_margin,
                    profit_margin_dollar: item.profit_margin_dollar,
                    price: item.price,
                    total: this.itemTotal(item),
                    is_bundle: item.kind === 'bundle',
                    is_labor: item.kind === 'labor',
                    is_new: item.kind === 'new',
                    material_tech_ticket_id: item.kind === 'labor' || item.kind === 'bundle'
                        ? null
                        : item.material_tech_ticket_id ?? null,
                    // Sin material_id no hay catálogo de donde recuperar modelo y descripción
                    ...(item.kind === 'new' || item.kind === 'labor'
                        ? { model: item.model?.trim() || null, description: item.description.trim() }
                        : {}),
                    components: item.components?.map(component => ({
                        material_id: component.kind === 'new' ? null : component.material_id,
                        is_new: component.kind === 'new',
                        material_tech_ticket_id: component.material_tech_ticket_id ?? null,
                        ...(component.kind === 'new'
                            ? {
                                model: component.model?.trim() || null,
                                description: component.description.trim(),
                            }
                            : {}),
                        quantity: component.quantity,
                        base_price: component.base_price,
                        profit_margin: component.profit_margin,
                        profit_margin_dollar: component.profit_margin_dollar,
                        total: this.itemTotal(component),
                    })) ?? [],
                })),
                subtotal: this.subtotal,
                iva_rate: this.ivaRate,
                iva: this.iva,
                total: this.total,
                delivery_time: quotation_terms.delivery_time?.trim() || null,
                payment_terms: quotation_terms.payment_terms?.trim() || null,
                validity_days: quotation_terms.validity_days ?? null,
            },
            user: this.user_session?.user
        };

        if (!ticketData?.sales_code && this.usersCommercial.length > 0) {
            this.utilsService.onWarn('Seleccione un asesor para poder continuar');
            return;
        }

        if (this.ticketIdEdit) {
            this.updateTicket(ticketData);
        } else {
            this.glpiService.saveTicketCommercial(ticketData, this.documents).subscribe({
                next: (data: any) => {
                    this.utilsService.onSuccess('Ticket registrado exitosamente.');
                    this.router.navigate(['/tickets-comercial'])
                },
                error: (error: any) => {
                    console.log(error)
                    this.utilsService.onError(error?.error?.message ?? 'Hubo un error al guardar, por favor intente nuevamente')
                }
            })
        }
    }

    updateTicket(data: any) {
        this.glpiService.updateTicketCommercial(data, this.documents).subscribe({
            next: (data: any) => {
                this.utilsService.onSuccess('Ticket actualizado exitosamente.');
                this.router.navigate(['/tickets-comercial'])
            },
            error: (error: any) => {
                console.log(error)
                this.utilsService.onError(error?.error?.message ?? 'Error al crear el registro, por favor intente nuevamente');
            }
        })
    }

}
