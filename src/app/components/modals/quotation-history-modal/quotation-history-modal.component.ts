import { CommonModule } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import { Component, EventEmitter, inject, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { TimelineModule } from 'primeng/timeline';
import { TooltipModule } from 'primeng/tooltip';
import { GlpiService } from 'src/app/services/glpi.service';
import { UtilsService } from 'src/app/services/utils.service';

/** Proforma cuyo historial se muestra. */
export interface QuotationHistoryTarget {
    id_quote: number;
    // Código del registro comercial, para el subtítulo
    code?: string;
}

/** Versión de GET /sale-quotation/{id_quote}/versions. */
interface QuotationVersion {
    id_version: number;
    quote_id: number;
    version_number: number;
    created_at: string;
    created_by?: string;
    total?: number;
    items_count?: number;
}

/**
 * Historial de la proforma en línea de tiempo: una versión por cada guardado
 * con cambios, con ver / descargar el PDF de cada una (formato actual).
 */
@Component({
    selector: 'app-quotation-history-modal',
    standalone: true,
    imports: [
        CommonModule,
        ButtonModule,
        DialogModule,
        ProgressSpinnerModule,
        TimelineModule,
        TooltipModule,
    ],
    templateUrl: './quotation-history-modal.component.html',
    styleUrls: ['./quotation-history-modal.component.sass']
})
export class QuotationHistoryModalComponent implements OnChanges {
    // El diálogo se muestra mientras haya una proforma
    @Input() quotation: QuotationHistoryTarget | null = null;
    @Output() closed = new EventEmitter<void>();

    private readonly glpiService = inject(GlpiService);
    private readonly utilsService = inject(UtilsService);

    versions: QuotationVersion[] = [];
    loading = false;
    // "<versión>-view" / "<versión>-download" mientras se genera el PDF
    busyKey: string | null = null;

    ngOnChanges(changes: SimpleChanges): void {
        if (changes['quotation'] && this.quotation) {
            this.loadVersions();
        }
    }

    loadVersions(): void {
        if (!this.quotation) return;
        this.loading = true;
        this.versions = [];
        this.glpiService.getSaleQuoteVersions(this.quotation.id_quote).subscribe({
            next: (response: any) => {
                this.loading = false;
                this.versions = response?.data ?? [];
            },
            error: (error: any) => {
                this.loading = false;
                console.error('Error al obtener el historial de la proforma:', error);
                this.utilsService.onError('No se pudo obtener el historial de la proforma.');
            }
        });
    }

    viewPdf(version: QuotationVersion): void {
        // La pestaña se abre antes de la petición para que el navegador no la bloquee como popup
        const tab = window.open('', '_blank');
        this.busyKey = `${version.version_number}-view`;
        this.glpiService.downloadSaleQuoteVersion(version.quote_id, version.version_number, true).subscribe({
            next: (response: HttpResponse<Blob>) => {
                this.busyKey = null;
                const url = window.URL.createObjectURL(response.body!);
                if (tab) {
                    tab.location.href = url;
                } else {
                    window.open(url, '_blank');
                }
                setTimeout(() => window.URL.revokeObjectURL(url), 60000);
            },
            error: (error: any) => {
                this.busyKey = null;
                tab?.close();
                console.error('Error al visualizar la versión de la proforma:', error);
                this.utilsService.onError('No se pudo abrir el PDF de la versión.');
            }
        });
    }

    downloadPdf(version: QuotationVersion): void {
        this.busyKey = `${version.version_number}-download`;
        this.glpiService.downloadSaleQuoteVersion(version.quote_id, version.version_number).subscribe({
            next: (response: HttpResponse<Blob>) => {
                this.busyKey = null;
                const url = window.URL.createObjectURL(response.body!);
                const link = window.document.createElement('a');
                link.href = url;
                link.download = this.utilsService.fileNameFromHeaders(
                    response.headers,
                    `cotizacion-${version.quote_id}-v${version.version_number}.pdf`
                );
                link.click();
                setTimeout(() => window.URL.revokeObjectURL(url), 1000);
            },
            error: (error: any) => {
                this.busyKey = null;
                console.error('Error al descargar la versión de la proforma:', error);
                this.utilsService.onError('No se pudo descargar el PDF de la versión.');
            }
        });
    }

    isLatest(version: QuotationVersion): boolean {
        return version === this.versions[0];
    }

    close(): void {
        this.versions = [];
        this.busyKey = null;
        this.closed.emit();
    }
}
