<script lang="ts">
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'ZanRender',
  props: {
    render: {
      type: Function,
      required: true
    }
  },
  setup(props) {
    return () => props.render()
  }
})
</script>
