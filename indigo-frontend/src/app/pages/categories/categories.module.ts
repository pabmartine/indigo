import { TooltipModule } from 'primeng/tooltip';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from 'src/app/shared/shared.module';
import { CategoriesComponent } from './categories.component';
import { AuthGuard } from 'src/app/utils/auth.guard';

const routes: Routes = [
  {
    path: '',
    component: CategoriesComponent,
    canActivate: [AuthGuard]
  }
];

@NgModule({
  declarations: [
    CategoriesComponent
  ],
  imports: [
    SharedModule,
    TooltipModule,
    RouterModule.forChild(routes)
  ]
})
export class CategoriesModule { }
