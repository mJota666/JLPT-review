import { AfterViewInit, Component, ViewEncapsulation } from '@angular/core';
import { mountClassroom } from './classroom.controller';

@Component({
  selector: 'jlpt-classroom',
  standalone: true,
  templateUrl: './classroom.component.html',
  encapsulation: ViewEncapsulation.None
})
export class ClassroomComponent implements AfterViewInit {
  ngAfterViewInit(): void {
    void mountClassroom();
  }
}
