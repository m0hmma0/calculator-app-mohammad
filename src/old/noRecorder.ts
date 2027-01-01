/** Stands in for the recording worker in the old browsers' build, which never records. */
export default class NoRecorder {
  constructor() {
    throw new Error('This browser cannot record');
  }
}
