import { Component, OnInit, computed, inject } from '@angular/core';

import { ButtonModule } from 'primeng/button';
import { PanelMenuModule } from 'primeng/panelmenu';
import { MenuService } from 'src/app/services/menu.service';
import { MessageService } from 'primeng/api';
import { CommonModule } from '@angular/common';
import { AuthService } from 'src/app/services/auth.service';
import { DialogModule } from 'primeng/dialog';
import { DropdownModule } from 'primeng/dropdown';
import { LogbookService } from 'src/app/services/logbook.service';
import { UtilsService } from 'src/app/services/utils.service';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { UserService } from 'src/app/services/user.service';

@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [
    CommonModule,
    ButtonModule,
    PanelMenuModule,
    DialogModule,
    DropdownModule,
    ProgressSpinnerModule
  ],
  // providers: [MessageService],
  templateUrl: './menu.component.html',
  styleUrls: ['./menu.component.sass']
})
export class MenuComponent implements OnInit {

  private readonly authService = inject(AuthService)
  private readonly menuService = inject(MenuService);
  private readonly logbookService = inject(LogbookService);
  private readonly utilsService = inject(UtilsService);
  private readonly userService = inject(UserService);

  toggle = computed(() => this.menuService.toggle());
  // user_storage = computed(() => this.userService.user_storage());
  user_permissions_signal = computed(() => this.authService.user_permissions_signal());
  
  user_permissions: string[] = [];
  user_session: any;
  showGenerateReport: boolean = false;
  isLoading: boolean = false;
  optionsReport = [
    'Pdf', 'Excel'
  ];
  optionSelected = '';


  items = computed(() => {
    return [
      {
        label: 'Dashboard',
        icon: 'pi pi-chart-pie',
        routerLink: ['dashboard'],
        command: () => { this.clickHiddenToggle(true) },
      },
      {
        label: 'Trabajos',
        icon: 'pi pi-th-large',
        routerLink: ['trabajos'],
        visible: this.user_permissions_signal()?.includes('VER_TRABAJOS'),
        command: () => { this.clickHiddenToggle(true) },
      },
      {
        label: 'Casos',
        icon: 'pi pi-list-check',
        visible: this.user_permissions_signal()?.includes('VER_INSPECCION'),
        command: () => { this.clickHiddenToggle(true) },
        items: [
          {
            label: 'Inspecciones',
            icon: 'pi pi-list-check',
            visible: this.user_permissions_signal()?.includes('VER_INSPECCION'),
            routerLink: ['inspecciones'],
            command: () => { this.clickHiddenToggle() }
          },
          {
            label: 'Soportes / Asistencias',
            icon: 'pi pi-list-check',
            visible: this.user_permissions_signal()?.includes('VER_INSPECCION'),
            routerLink: ['soportes-asistencias'],
            command: () => { this.clickHiddenToggle() }
          },
          {
            label: 'Nuevo',
            icon: 'pi pi-list-check',
            visible: this.user_permissions_signal()?.includes('NUEVA_INSPECCION'),
            routerLink: ['nueva-inspeccion'],
            command: () => { this.clickHiddenToggle() }
          },
          {
            label: 'Por aprobar',
            icon: 'pi pi-list-check',
            visible: this.user_permissions_signal()?.includes('APROBAR_INSPECCION'),
            routerLink: ['inspecciones-por-aprobar'],
            command: () => { this.clickHiddenToggle() }
          }
        ]
        
      },
      {
        label: 'Logística',
        icon: 'pi pi-cart-plus',
        visible: this.user_permissions_signal()?.includes('LOGISTICA'),
        command: () => { this.clickHiddenToggle(true) },
        items: [
          {
            label: 'Materiales / Equipos',
            icon: 'pi pi-inbox',
            routerLink: ['productos'],
            visible: this.user_permissions_signal()?.includes('LOGISTICA'),
            command: () => { this.clickHiddenToggle(true) },
          },
          {
            label: 'Pendientes',
            icon: 'pi pi-inbox',
            routerLink: ['productos-pendientes'],
            visible: this.user_permissions_signal()?.includes('PENDIENTES_PRODUCTOS'),
            command: () => { this.clickHiddenToggle(true) },
          },
        ]
      },
      {
        label: 'Clientes',
        icon: 'pi pi-building',
        routerLink: ['clientes'],
        visible: this.user_permissions_signal()?.includes('VER_CLIENTES'),
        command: () => { this.clickHiddenToggle(true) }
      },
      {
        label: 'Solicitudes Tecnico',
        icon: 'pi pi-list-check',
        routerLink: ['tickets-tecnicos'],
        visible: this.user_permissions_signal()?.includes('VER_TICKETS_TECNICOS'),
        command: () => { this.clickHiddenToggle(true) },
        
      },
      {
        label: 'Solicitudes Comercial',
        icon: 'pi pi-list-check',
        routerLink: ['tickets-comercial'],
        visible: this.user_permissions_signal()?.includes('VER_TICKETS_COMERCIALES'),
        command: () => { this.clickHiddenToggle(true) },
        
      },
      {
        label: 'Solicitudes Proyectos',
        icon: 'pi pi-list-check',
        routerLink: ['tickets-proyectos'],
        visible: this.user_permissions_signal()?.includes('VER_TICKETS_PROYECTOS'),
        command: () => { this.clickHiddenToggle(true) },
        
      },
      {
        label: 'Solicitudes Contabilidad',
        icon: 'pi pi-list-check',
        routerLink: ['tickets-financieros'],
        visible: this.user_permissions_signal()?.includes('VER_TICKETS_FINANCIEROS'),
        command: () => { this.clickHiddenToggle(true) },
        
      },
      {
        label: 'Proyectos técnicos',
        icon: 'pi pi-folder-open',
        visible: this.user_permissions_signal()?.includes('VER_PROYECTOS'),
        items: [
          {
            label: 'Proyectos técnicos',
            icon: 'pi pi-list-check',
            visible: this.user_permissions_signal()?.includes('VER_PROYECTOS'),
            routerLink: ['proyectos-tecnicos'],
            command: () => { this.clickHiddenToggle() }
          },
          {
            label: 'Fiscalización',
            icon: 'pi pi-list-check',
            visible: this.user_permissions_signal()?.includes('VER_FISCALIZACION'),
            routerLink: ['fiscalizaciones'],
            command: () => { this.clickHiddenToggle() }
          },
          {
            label: 'Nueva fiscalización',
            icon: 'pi pi-file-check',
            visible: this.user_permissions_signal()?.includes('NUEVA_FISCALIZACION'),
            routerLink: ['nueva-fiscalizacion'],
            command: () => { this.clickHiddenToggle() }
          }
        ]
      },
      {
        label: 'Cerrar Sesión',
        icon: 'pi pi-sign-out',
        command: () => this.logout()
      }
    ];
  })

  ngOnInit() {
    this.user_session = this.userService.getDataSession();
    const attributes = this.user_session?.attributes
    this.authService.setPermissionsUser(attributes.permissions);
    this.userService.setUserStorage(this.user_session)
    // this.calculateUserPermissions();
  }

  clickHiddenToggle(flag?: boolean) {
    const screenWidth = window.innerWidth;

    if (screenWidth <= 600 && !flag) {
      this.menuService.changeToggle();
    } else if (screenWidth > 600 && !this.toggle()) {
      this.menuService.changeToggle();
    }


  }

  calculateUserPermissions() {
    // Lógica para calcular y retornar los permisos del usuario
    if (this.user_session) {
      const rolePermissionsMap: { [key: string]: string } = {
        'VENTAS': 'VENTAS',
        'GESTION-USUARIO': 'GESTION-USUARIO',
        'PROSPECCION': 'PROSPECCION',
        'OFERTA': 'OFERTA',
        'DIRECCION': 'DIRECCION',
        'CONDICIONES-COMERCIALES': 'CONDICIONES-COMERCIALES',
        'PRODUCTOS': 'PRODUCTOS',
        'ENTIDADES-EXTERNAS': 'ENTIDADES-EXTERNAS',
        'PROCESOS': 'PROCESOS',
        'SEGURIDAD': 'SEGURIDAD',
        'METRICAS': 'METRICAS'
      };

      for (let permisos of this.user_session.groups) {
        const roles = permisos.realmRoles;

        if (roles?.length > 0) {
          for (let rol of roles) {
            const uppercaseRol = rol.toUpperCase();

            // Iterar sobre las claves (prefijos) del objeto rolePermissionsMap
            for (let prefix in rolePermissionsMap) {
              if (uppercaseRol.startsWith(prefix) && !this.user_permissions.includes(rolePermissionsMap[prefix])) {
                this.user_permissions.push(rolePermissionsMap[prefix]);
              }
            }

            this.user_permissions.push(uppercaseRol);
          }
        }
      }

      this.authService.setPermissionsUser(this.user_permissions)
    }

  }

  changeOptionReport(event: any) {
    this.optionSelected = event?.value;
  }

  generateReport() {
    this.showGenerateReport = false;
    this.isLoading = true;

    const isExcel = this.optionSelected === 'Excel';

    const request$ = isExcel
      ? this.logbookService.getGenerateReportExcel()
      : this.logbookService.getGenerateReportPdf();

    const defaultName = isExcel ? 'reporte_excel' : 'reporte_pdf';

    request$.subscribe({
      next: (response: any) => {
        this.isLoading = false;
        this.utilsService.downloadFile(response, defaultName);
      },
      error: () => {
        this.isLoading = false;
        this.utilsService.onError('Error al generar el archivo');
      }
    });
  }

  logout() {
    this.authService.logout()
  }

  toggleMenu() {
    this.menuService.changeToggle();
  }

  expandedSidenav() {
    if (!this.toggle()) {
      this.menuService.changeToggle();
    }
  }
}
