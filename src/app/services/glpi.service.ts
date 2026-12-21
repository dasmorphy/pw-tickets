import { HttpClient, HttpParams, HttpResponse } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { v4 as uuidv4 } from 'uuid';
import { environment } from "src/environments/environment.development";
import { NewClient, NewLocation } from "../models/client";
import { NewProvider } from "../models/logistic";

@Injectable({
    providedIn: 'root'
})
export class GlpiService {
    private readonly http = inject(HttpClient);


    getTickets(first: number, rows: number) {
        const end = first + rows - 1;
        let params = new HttpParams().set('endpoint', `Ticket?sort=date&order=DESC&expand_dropdowns=true&range=${first}-${end}`);

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/glpi-by-pass`, {
            params,
            observe: 'response'
        });
    }

    getDetailTicket(id_ticket: number) {
        let params = new HttpParams().set('endpoint', `Ticket/${id_ticket}?with_documents=true&expand_dropdowns=true&get_hateoas=false`);

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/glpi-by-pass`, {
            params,
            observe: 'response'
        });
    }

    downloadDocument(documentId: number): Observable<Blob> {
        let params = new HttpParams().set('endpoint', `Document/${documentId}?alt=media`);

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/generate-document-glpi`, {
            params,
            responseType: 'blob'
        });
    }

    /** Archivo adjunto de una inspección. Con inline=true el backend lo sirve para visualizarlo. */
    downloadInspectionDocument(idDocument: number, inline = false): Observable<Blob> {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/inspection-documents/${idDocument}`, {
            params: new HttpParams().set('inline', inline),
            responseType: 'blob'
        });
    }

    /** Elimina el documento de inspection_documents y su archivo del servidor. */
    deleteInspectionDocument(idDocument: number) {
        return this.http.delete(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/inspection-documents/${idDocument}`);
    }

    // Respuesta completa: el nombre del archivo ("<código> - <proyecto>.pdf") viene en Content-Disposition
    downloadSaleQuote(idDocument: number, inline = false): Observable<HttpResponse<Blob>> {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/sale-quotation/${idDocument}/pdf`, {
            params: new HttpParams().set('inline', inline),
            responseType: 'blob',
            observe: 'response'
        });
    }

    // Misma proforma que el PDF, en Word (.docx)
    downloadSaleQuoteWord(idQuote: number): Observable<HttpResponse<Blob>> {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/sale-quotation/${idQuote}/word`, {
            responseType: 'blob',
            observe: 'response'
        });
    }

    downloadSaleQuoteExcel(idQuote: number): Observable<HttpResponse<Blob>> {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/sale-quotation/${idQuote}/excel`, {
            responseType: 'blob',
            observe: 'response'
        });
    }

    // Historial de la proforma: una versión por cada guardado con cambios (la más reciente primero)
    getSaleQuoteVersions(idQuote: number) {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/sale-quotation/${idQuote}/versions`);
    }

    // PDF de una versión de la proforma, con el formato actual
    downloadSaleQuoteVersion(idQuote: number, versionNumber: number, inline = false): Observable<HttpResponse<Blob>> {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/sale-quotation/${idQuote}/versions/${versionNumber}/pdf`, {
            params: new HttpParams().set('inline', inline),
            responseType: 'blob',
            observe: 'response'
        });
    }

    getClients() {
        return this.http.get(`${environment.apiTicket}/rest/technical-control-api/v1.0/clients`);
    }

    getClientCompanies() {
        return this.http.get(`${environment.apiTicket}/rest/technical-control-api/v1.0/client-companies`);
    }

    // Envía client_company_id (empresa existente) o client_company (empresa nueva), no ambos
    saveClient(data: NewClient) {
        return this.http.post(`${environment.apiTicket}/rest/technical-control-api/v1.0/clients`, { data });
    }

    saveLocation(data: NewLocation) {
        return this.http.post(`${environment.apiTicket}/rest/technical-control-api/v1.0/location`, { data });
    }

    updateLocation(id_location: number, data: NewLocation) {
        return this.http.put(`${environment.apiTicket}/rest/technical-control-api/v1.0/location/${id_location}`, { data });
    }

    deleteLocation(id_location: number) {
        return this.http.delete(`${environment.apiTicket}/rest/technical-control-api/v1.0/location/${id_location}`);
    }

    getLocationsClient(id_client: number) {
        return this.http.get(`${environment.apiTicket}/rest/technical-control-api/v1.0/location`, {
            params: new HttpParams().set('client_id', id_client)
        });
    }

    /**
     * Arma el multipart/form-data que esperan los POST de gestión interna:
     * data (JSON en texto), files (opcionales, repetidos) y los datos de trazabilidad.
     * El interceptor no modifica el body cuando es FormData, por eso channel y
     * externalTransactionId se agregan aquí.
     */
    private buildMultipart(data: any, files: File[] = []): FormData {
        const formData = new FormData();
        formData.append('data', JSON.stringify(data));
        formData.append('channel', 'TLSG_WEB');
        formData.append('externalTransactionId', uuidv4());
        files.forEach(file => formData.append('files', file, file.name));
        return formData;
    }

    saveInspectionTechnical(data: any, files: File[] = []) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/inspection`, this.buildMultipart(data, files))
    }

    saveTicketTechnical(data: any, files: File[] = []) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-technical`, this.buildMultipart(data, files))
    }

    // Los documentos se agregan a los de la inspección
    updateTicketTechnical(data: any, files: File[] = []) {
        return this.http.put(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-technical`, this.buildMultipart(data, files))
    }

    updateInspectionTechnical(id_inspection: number, data: any) {
        return this.http.put(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/inspection/${id_inspection}`, {data})
    }

    saveTicketCommercial(data: any, files: File[] = []) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-commercial`, this.buildMultipart(data, files))
    }

    // Los documentos se agregan a los de la inspección
    updateTicketCommercial(data: any, files: File[] = []) {
        return this.http.put(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-commercial`, this.buildMultipart(data, files))
    }

    saveTicketFinancial(data: any, files: File[] = []) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-financial`, this.buildMultipart(data, files))
    }

    // Los documentos se agregan a los de la inspección
    updateTicketFinancial(data: any, files: File[] = []) {
        return this.http.put(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-financial`, this.buildMultipart(data, files))
    }

    getTicketsTechnical(filters?: any) {
        let params = new HttpParams();

        if (filters?.pending_commercial) {
            params = params.set('pending_commercial', filters.pending_commercial);
        }

        if (filters?.ticket_technical_id) {
            params = params.set('ticket_technical_id', filters.ticket_technical_id);
        }

        if (filters?.user) {
            params = params.set('user', filters.user);
        }

        if (filters?.status) {
            params = params.set('status', filters.status);
        }

        // Rol técnico: registros de los que es responsable (las Asistencias en
        // management_status Completado no se devuelven)
        if (filters?.responsible) {
            params = params.set('responsible', filters.responsible);
        }

        // type admite varios valores, se envía repetido (ej: type=Inspección&type=Asistencia)
        if (filters?.type?.length) {
            const types: string[] = Array.isArray(filters.type) ? filters.type : [filters.type];
            types.forEach(type => params = params.append('type', type));
        }

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-technical`,
            {params}
        );
    }

    getProviders() {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/providers`);
    }

    // Solo provider es obligatorio; user se guarda en created_by
    saveProvider(data: NewProvider) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/providers`, {
            data,
            channel: 'TLSG_WEB',
            externalTransactionId: uuidv4(),
        });
    }

    // Cambios del técnico en los materiales de un registro devuelto (se aplican a la proforma al aprobarlo)
    getTechnicalMaterialChanges(inspection_id: number) {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/technical-material-changes/${inspection_id}`);
    }

    getInspectionMaterials(inspection_id: number) {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/inspection-materials`, {
            params: new HttpParams().set('inspection_id', inspection_id)
        });
    }

    /** Filtros de GET /register-commercial; los comparte con su exportación a Excel. */
    private commercialParams(filters?: any): HttpParams {
        let params = new HttpParams();

        if (filters?.page !== undefined && filters?.page !== null) {
            params = params.set('page', filters.page);
        }

        if (filters?.page_size !== undefined && filters?.page_size !== null) {
            params = params.set('page_size', filters.page_size);
        }

        const simple = [
            'is_registred', 'pending_financial', 'ticket_commercial_id', 'sales_user',
            'start_date', 'end_date', 'status_id', 'origin_id', 'type_solution_id', 'priority',
        ];
        simple.forEach(name => {
            const value = filters?.[name];
            if (value !== undefined && value !== null && value !== '') {
                params = params.set(name, value);
            }
        });

        // client_id admite varios ids, se envían separados por coma (ej: client_id=1,2,3)
        if (filters?.client_id?.length) {
            params = params.set('client_id', filters.client_id.join(','));
        }

        return params;
    }

    getTicketsCommercial(filters?: any) {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-commercial`, {
            params: this.commercialParams(filters)
        });
    }

    // Respuesta completa: el nombre del archivo viene en Content-Disposition
    downloadTicketsCommercialExcel(filters?: any): Observable<HttpResponse<Blob>> {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-commercial/excel`, {
            params: this.commercialParams(filters),
            responseType: 'blob',
            observe: 'response'
        });
    }

    getCommercialTypeSolution() {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/type-solution`);
    }

    getCommercialStatus() {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/commercial-ticket-status`);
    }

    getCommercialOrigin() {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/commercial-origin`);
    }

    getInspectionTechnical(filters?: any) {
        let params = new HttpParams();

        if (filters?.id_inspection) {
            params = params.set('id_inspection', filters.id_inspection);
        }

        if (filters?.pending_technical) {
            params = params.set('pending_technical', filters.pending_technical);
        }

        if (filters?.responsible_id) {
            params = params.set('responsible_id', filters.responsible_id);
        }

        if (filters?.pending_commercial) {
            params = params.set('pending_commercial', filters.pending_commercial);
        }

        if (filters?.sales_user) {
            params = params.set('sales_user', filters.sales_user);
        }

        // Soportes con approve_support en false o null (la Asistencia se aprueba con su registro técnico)
        if (filters?.pending_approve_support) {
            params = params.set('pending_approve_support', filters.pending_approve_support);
        }

        // type admite varios valores, se envía repetido (ej: type=Soporte&type=Asistencia)
        if (filters?.type?.length) {
            const types: string[] = Array.isArray(filters.type) ? filters.type : [filters.type];
            types.forEach(type => params = params.append('type', type));
        }

        // client_id admite varios ids, se envían separados por coma (ej: client_id=1,2,3)
        if (filters?.client_id?.length) {
            params = params.set('client_id', filters.client_id.join(','));
        }

        if (filters?.start_date) {
            params = params.set('start_date', filters.start_date);
        }

        if (filters?.end_date) {
            params = params.set('end_date', filters.end_date);
        }

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/inspection`, {params});
    }

    getTicketsFinancial(filters?: any) {
        let params = new HttpParams();

        if (filters?.page !== undefined && filters?.page !== null) {
            params = params.set('page', filters.page);
        }

        if (filters?.page_size !== undefined && filters?.page_size !== null) {
            params = params.set('page_size', filters.page_size);
        }

        if (filters?.ticket_financial_id) {
            params = params.set('ticket_financial_id', filters.ticket_financial_id);
        }

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/register-financial`, {
            params
        });
    }

    approveCommercialTicket(data: any) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/approve-commercial-ticket`, {data});
    }

    // Devuelve a Técnica un registro de Comercial cuya gestión no está aprobada;
    // la gestión comercial queda en "Devuelto a Técnica" (status_id 9)
    returnToTechnical(data: { inspection_id: number; reason: string; user: string }) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/return-to-technical`, {
            data,
            channel: 'TLSG_WEB',
            externalTransactionId: uuidv4(),
        });
    }

    // Borrado lógico: la inspección y sus registros asociados dejan de aparecer
    deleteInspection(data: { inspection_id: number; reason: string; user: string }) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/delete-inspection`, {
            data,
            channel: 'TLSG_WEB',
            externalTransactionId: uuidv4(),
        });
    }

    approveTechnicalInspection(data: any) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/approve-technical-inspection`, {data});
    }

    // data: { id_inspection, user } -> approve_support = true
    approveSupport(data: { id_inspection: number; user: string }) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/approve-support`, {
            data,
            channel: 'TLSG_WEB',
            externalTransactionId: uuidv4(),
        });
    }

    saveFollowup(data: any) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/followup-commercial`, {data});
    }

    getFollowups(filters?: any) {
        let params = new HttpParams();

        if (filters?.id_commercial) {
            params = params.set('id_commercial', filters.id_commercial);
        }

        if (filters?.user) {
            params = params.set('user', filters.user);
        }

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/followup-commercial`, {
            params
        });
    }

    saveFollowupFinancial(data: any) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/followup-financial`, {data});
    }

    getFollowupsFinancial(filters?: any) {
        let params = new HttpParams();

        if (filters?.id_financial) {
            params = params.set('id_financial', filters.id_financial);
        }

        if (filters?.id_commercial) {
            params = params.set('id_commercial', filters.id_commercial);
        }

        if (filters?.type) {
            params = params.set('type', filters.type);
        }

        if (filters?.user) {
            params = params.set('user', filters.user);
        }

        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/followup-financial`, {
            params
        });
    }

    getAreaTicketHistory(ticketId: number | string) {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/history-area-ticket/${ticketId}`);
    }

    getDashboard() {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/dashboard`);
    }

    getProjectActivities() {
        return this.http.get(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/dashboard/project-activities`);
    }

    // data: { id_inspection, user } -> actualiza sales_user de la inspección
    assignSalesUser(data: { id_inspection: number | string; user: string }) {
        return this.http.post(`${environment.apiTicket}/rest/proxy-glpi-api/v1.0/assign-ticket-commercial`, { data });
    }

}
