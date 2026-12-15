export function mediaService(repository) {
  return {
    async list(filters) {
      return { items: await repository.list(filters) }
    }
  }
}
